/**
 * 상품 단일 조회 API 성능 테스트
 * 
 * 테스트 대상: GET /api/v1/products/{productId}
 * 
 * 실행 방법:
 *   k6 run product-detail-test.js
 * 
 * 결과를 JSON으로 저장:
 *   k6 run --out json=results.json product-detail-test.js
 * 
 * 환경변수로 BASE_URL 설정:
 *   BASE_URL=http://localhost:8080 k6 run product-detail-test.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';

// ============================================================================
// 설정
// ============================================================================

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';
const NUM_PRODUCTS = 100000;

// 커스텀 메트릭
const errorRate = new Rate('errors');
const productDetailDuration = new Trend('product_detail_duration', true);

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
        'product_detail_duration': [
            'p(50)<100',
            'p(95)<300',
            'p(99)<500',
        ],
        // 에러율 SLO
        'errors': ['rate<0.001'],  // 에러율 < 0.1%
        // 처리량
        'http_reqs': ['rate>100'], // 100 req/s 이상
    },
};

// ============================================================================
// 헬퍼 함수
// ============================================================================

/**
 * 랜덤 상품 ID 생성
 *
 * 실제 트래픽을 시뮬레이션하기 위해:
 * - 80%: 최근 상품 (ID가 높은 것) 조회 - 핫한 상품
 * - 20%: 전체 범위에서 랜덤 조회 - 롱테일
 */
function getRandomProductId() {
    if (Math.random() < 0.8) {
        // 최근 상품 (상위 20%)
        const recentStart = Math.floor(NUM_PRODUCTS * 0.8);
        return Math.floor(Math.random() * (NUM_PRODUCTS - recentStart)) + recentStart + 1;
    } else {
        // 전체 범위
        return Math.floor(Math.random() * NUM_PRODUCTS) + 1;
    }
}

// ============================================================================
// 테스트 시나리오
// ============================================================================

export default function () {
    const productId = getRandomProductId();
    const url = `${BASE_URL}/api/v1/products/${productId}`;

    const response = http.get(url, {
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        tags: { name: 'GetProductDetail' },
    });

    // 응답 시간 기록
    productDetailDuration.add(response.timings.duration);

    // 검증
    const checkResult = check(response, {
        'status is 200': (r) => r.status === 200,
        'response has data': (r) => {
            try {
                const body = JSON.parse(r.body);
                return body.data !== undefined;
            } catch {
                return false;
            }
        },
        'response has product id': (r) => {
            try {
                const body = JSON.parse(r.body);
                return body.data?.product?.id !== undefined;
            } catch {
                return false;
            }
        },
        'response time < 500ms': (r) => r.timings.duration < 500,
    });

    // 에러율 기록
    errorRate.add(!checkResult);

    // 사용자 시뮬레이션: 약간의 think time
    sleep(Math.random() * 0.5 + 0.1); // 0.1 ~ 0.6초
}

// ============================================================================
// 테스트 종료 후 요약
// ============================================================================

export function handleSummary(data) {
    const durationValues = data.metrics.http_req_duration?.values || {};

    const p50 = durationValues.med;
    const p95 = durationValues['p(95)'];
    const p99 = durationValues['p(99)'];
    const avg = durationValues.avg;
    const max = durationValues.max;

    const count = data.metrics.http_reqs?.values?.count;
    const rate = data.metrics.http_reqs?.values?.rate;
    const httpErrorRate = data.metrics.errors?.values?.rate || 0;

    const summary = {
        timestamp: new Date().toISOString(),
        test: 'product-detail-test',
        metrics: {
            http_req_duration: { p50, p95, p99, avg, max },
            http_reqs: { count, rate },
            errors: { rate: httpErrorRate },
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
    console.log(`\n❌ 에러율: ${(httpErrorRate * 100).toFixed(3)}%`);
    console.log('\n' + '='.repeat(60));

    return {
        'summary.json': JSON.stringify(summary, null, 2),
        stdout: '',
    };
}