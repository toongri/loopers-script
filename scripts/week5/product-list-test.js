/**
 * 상품 목록 조회 API 성능 테스트
 * 
 * 테스트 대상: GET /api/v1/products
 * 
 * 실행 방법:
 *   k6 run product-list-test.js
 * 
 * 결과를 JSON으로 저장:
 *   k6 run --out json=results.json product-list-test.js
 * 
 * 환경변수로 BASE_URL 설정:
 *   BASE_URL=http://localhost:8080 k6 run product-list-test.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// ============================================================================
// 설정
// ============================================================================

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const NUM_BRANDS = 5000;

// 커스텀 메트릭
const errorRate = new Rate('errors');              // HTTP 에러율 (4xx, 5xx)
const sloFailRate = new Rate('slo_violations');    // SLO 미달율 (500ms 초과)
const productListDuration = new Trend('product_list_duration', true);

// ============================================================================
// 테스트 옵션
// ============================================================================

export const options = {
    // 부하 프로파일: Ramp-up → Steady → Ramp-down
    stages: [
        { duration: '30s', target: 100 },  // Ramp-up: 30초 동안 100 VU까지 증가
        { duration: '2m', target: 100 },   // Steady: 2분간 100 VU 유지
        { duration: '30s', target: 0 },    // Ramp-down: 30초 동안 0으로 감소
    ],

    // handleSummary에서 사용할 통계 지정
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],

    // SLO 기반 임계값
    thresholds: {
        // 응답 시간 SLO
        'http_req_duration': [
            'p(50)<100',   // p50 < 100ms
            'p(95)<300',   // p95 < 300ms
            'p(99)<500',   // p99 < 500ms
        ],
        // 커스텀 메트릭 임계값
        'product_list_duration': [
            'p(50)<100',
            'p(95)<300',
            'p(99)<500',
        ],
        // HTTP 에러율 SLO (4xx, 5xx)
        'errors': ['rate<0.001'],  // HTTP 에러율 < 0.1%
        // SLO 미달율 (500ms 초과 응답 비율)
        'slo_violations': ['rate<0.01'],  // 99% 이상이 500ms 이내 응답
        // 처리량
        'http_reqs': ['rate>100'], // 100 req/s 이상
    },
};

// ============================================================================
// 헬퍼 함수
// ============================================================================

/**
 * 가중치 기반 랜덤 선택
 */
function weightedRandom(options) {
    const totalWeight = options.reduce((sum, opt) => sum + opt.weight, 0);
    let random = Math.random() * totalWeight;

    for (const option of options) {
        random -= option.weight;
        if (random <= 0) {
            return option.value;
        }
    }
    return options[options.length - 1].value;
}

/**
 * 요청 파라미터 생성
 *
 * 분포:
 * - brandId: 50% null, 50% 랜덤(1~5000)
 * - sort: 34% LATEST, 33% PRICE_ASC, 33% LIKES_DESC
 * - page: 80% 0, 15% 1, 5% 2~5
 * - size: 고정 20
 */
function generateQueryParams() {
    const params = [];

    // brandId: 50% 확률로 설정
    if (Math.random() < 0.5) {
        const brandId = Math.floor(Math.random() * NUM_BRANDS) + 1;
        params.push(`brandId=${brandId}`);
    }

    // sort: 균등 분포
    const sortOptions = [
        { value: 'LATEST', weight: 34 },
        { value: 'PRICE_ASC', weight: 33 },
        { value: 'LIKES_DESC', weight: 33 },
    ];
    params.push(`sort=${weightedRandom(sortOptions)}`);

    // page: 첫 페이지 집중
    const pageOptions = [
        { value: 0, weight: 80 },
        { value: 1, weight: 15 },
        { value: Math.floor(Math.random() * 4) + 2, weight: 5 }, // 2~5
    ];
    params.push(`page=${weightedRandom(pageOptions)}`);

    // size: 고정
    params.push('size=20');

    return params.join('&');
}

// ============================================================================
// 테스트 시나리오
// ============================================================================

export default function () {
    const queryParams = generateQueryParams();
    const url = `${BASE_URL}/api/v1/products?${queryParams}`;

    const response = http.get(url, {
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        tags: { name: 'GetProducts' },
    });

    // 응답 시간 기록
    productListDuration.add(response.timings.duration);

    // HTTP 에러 체크 (4xx, 5xx)
    const isHttpSuccess = response.status >= 200 && response.status < 400;
    errorRate.add(!isHttpSuccess);

    // SLO 체크 (500ms 이내 응답)
    const meetsSlo = response.timings.duration < 500;
    sloFailRate.add(!meetsSlo);

    // 상세 검증 (로그용)
    check(response, {
        'status is 200': (r) => r.status === 200,
        'response has data': (r) => {
            try {
                const body = JSON.parse(r.body);
                return body.data !== undefined;
            } catch {
                return false;
            }
        },
        'response time < 500ms': (r) => r.timings.duration < 500,
    });

    // 사용자 시뮬레이션: 약간의 think time
    sleep(Math.random() * 0.5 + 0.1); // 0.1 ~ 0.6초
}

// ============================================================================
// 테스트 종료 후 요약
// ============================================================================

export function handleSummary(data) {
    const durationValues = data.metrics.http_req_duration?.values || {};
    const customDurationValues = data.metrics.product_list_duration?.values || {};

    // k6 기본 메트릭은 p(90), p(95)만 제공, p(99)는 커스텀 Trend에서 가져옴
    const p50 = durationValues.med;
    const p95 = durationValues['p(95)'];
    const p99 = customDurationValues['p(99)'];
    const avg = durationValues.avg;
    const max = durationValues.max;

    const count = data.metrics.http_reqs?.values?.count;
    const rate = data.metrics.http_reqs?.values?.rate;
    const httpErrorRate = data.metrics.errors?.values?.rate || 0;
    const sloViolationRate = data.metrics.slo_violations?.values?.rate || 0;

    const summary = {
        timestamp: new Date().toISOString(),
        test: 'product-list-test',
        metrics: {
            http_req_duration: { p50, p95, p99, avg, max },
            http_reqs: { count, rate },
            errors: { rate: httpErrorRate },
            slo_violations: { rate: sloViolationRate },
        },
        thresholds: data.thresholds,
    };

    const formatMs = (val) => val != null ? `${val.toFixed(2)}ms` : 'N/A';

    console.log('\n' + '='.repeat(60));
    console.log('📊 테스트 결과 요약');
    console.log('='.repeat(60));
    console.log(`\n⏱️  응답 시간:`);
    console.log(`   p50: ${formatMs(p50)}`);
    console.log(`   p95: ${formatMs(p95)}`);
    console.log(`   p99: ${formatMs(p99)}`);
    console.log(`   avg: ${formatMs(avg)}`);
    console.log(`   max: ${formatMs(max)}`);
    console.log(`\n📈 처리량:`);
    console.log(`   total: ${count || 0} requests`);
    console.log(`   rate: ${rate?.toFixed(2) || 0} req/s`);
    console.log(`\n❌ HTTP 에러율: ${(httpErrorRate * 100).toFixed(3)}%`);
    console.log(`⚠️  SLO 미달율 (>500ms): ${(sloViolationRate * 100).toFixed(1)}%`);
    console.log('\n' + '='.repeat(60));

    return {
        'summary.json': JSON.stringify(summary, null, 2),
        stdout: '',
    };
}