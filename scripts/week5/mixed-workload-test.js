/**
 * Mixed Workload 성능 테스트
 *
 * 여러 API를 가중치 기반으로 호출하며, 상품 목록 조회 API를 타겟으로 측정
 *
 * 실행 방법:
 *   k6 run mixed-workload-test.js
 *
 * 결과를 JSON으로 저장:
 *   k6 run --out json=results.json mixed-workload-test.js
 *
 * 환경변수로 BASE_URL 설정:
 *   BASE_URL=http://localhost:8080 k6 run mixed-workload-test.js
 */

import http from 'k6/http';
import { check, sleep } from 'k6';
import { Rate, Trend } from 'k6/metrics';
import { randomIntBetween } from 'https://jslib.k6.io/k6-utils/1.2.0/index.js';
import exec from 'k6/execution';

// ============================================================================
// 설정 (product-list-test.js와 동기화)
// ============================================================================

const BASE_URL = __ENV.BASE_URL || 'http://localhost:8080';

// 데이터 범위 (시드 데이터 기준)
const CONFIG = {
    maxProductId: 100000,  // 10만 건
    maxBrandId: 5000,      // 5천 개
    maxCouponId: 100,
};

// API 비중 (가중치)
const API_WEIGHTS = {
    PRODUCT_LIST: 40,      // 40% - 타겟
    PRODUCT_DETAIL: 25,    // 25%
    USER_GET: 10,          // 10%
    COUPON_LIST: 8,        // 8%
    POINT_BALANCE: 7,      // 7%
    LIKE_TOGGLE: 5,        // 5%
    ORDER_CREATE: 3,       // 3%
    COUPON_ISSUE: 2,       // 2%
};

// 정렬 타입 (상품 목록 조회) - product-list-test.js와 동일
const SORT_OPTIONS = [
    { value: 'LATEST', weight: 34 },
    { value: 'PRICE_ASC', weight: 33 },
    { value: 'LIKES_DESC', weight: 33 },
];

// 페이지 분포 (현실적 감소 패턴)
const PAGE_OPTIONS = [
        { value: 0, weight: 80 },
        { value: 1, weight: 15 },
        { value: Math.floor(Math.random() * 4) + 2, weight: 5 }, // 2~5
];

// ============================================================================
// 커스텀 메트릭
// ============================================================================

const errorRate = new Rate('errors');                          // HTTP 에러율 (4xx, 5xx)
const sloFailRate = new Rate('slo_violations');                // SLO 미달율 (500ms 초과)
const productListDuration = new Trend('product_list_duration', true);

// ============================================================================
// 테스트 옵션
// ============================================================================

export const options = {
    stages: [
        { duration: '30s', target: 100 },  // Ramp-up
        { duration: '2m', target: 100 },   // Steady state
        { duration: '30s', target: 0 },    // Ramp-down
    ],

    // handleSummary에서 사용할 통계 지정
    summaryTrendStats: ['avg', 'min', 'med', 'max', 'p(90)', 'p(95)', 'p(99)'],

    // SLO 기반 임계값
    thresholds: {
        // 타겟 API 응답 시간 SLO
        'product_list_duration': [
            'p(50)<100',
            'p(95)<300',
            'p(99)<500',
        ],
        // HTTP 에러율 SLO
        'errors': ['rate<0.01'],           // HTTP 에러율 < 1%
        // SLO 미달율 (500ms 초과 응답 비율)
        'slo_violations': ['rate<0.01'],   // 99% 이상이 500ms 이내 응답
        // 전체 HTTP 실패율
        'http_req_failed': ['rate<0.01'],
    },
};

// ============================================================================
// VU별 상태 저장소
// ============================================================================

const vuState = {};

// ============================================================================
// 유틸리티 함수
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
 * 가중치 기반 랜덤 선택 (인덱스 반환) - API 선택용
 */
function weightedRandomIndex(weights) {
    const total = weights.reduce((a, b) => a + b, 0);
    let random = Math.random() * total;

    for (let i = 0; i < weights.length; i++) {
        random -= weights[i];
        if (random <= 0) return i;
    }
    return weights.length - 1;
}

/**
 * API 선택
 */
function selectApi() {
    const weights = Object.values(API_WEIGHTS);
    const apis = Object.keys(API_WEIGHTS);
    return apis[weightedRandomIndex(weights)];
}

/**
 * 정렬 타입 선택 (product-list-test.js와 동일)
 */
function selectSort() {
    return weightedRandom(SORT_OPTIONS);
}

/**
 * 페이지 선택 (현실적 분포)
 */
function selectPage() {
    return weightedRandom(PAGE_OPTIONS);
}

function getRandomProductId() {
    return randomIntBetween(1, CONFIG.maxProductId);
}

/**
 * brandId 선택 (product-list-test.js와 동일: 50% 확률)
 */
function getRandomBrandId() {
    if (Math.random() < 0.5) {
        return randomIntBetween(1, CONFIG.maxBrandId);
    }
    return null;
}

function getRandomCouponId() {
    return randomIntBetween(1, CONFIG.maxCouponId);
}

// ============================================================================
// API 호출 함수들
// ============================================================================

/**
 * 회원가입 (VU 시작 시 1회)
 * 중복 방지를 위해 timestamp 전체 + 랜덤값 사용
 */
function signUp(vuId) {
    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 6); // 4자리 랜덤 문자열
    const genders = ['MALE', 'FEMALE'];

    // username: u + vuId(2자리) + timestamp 뒤 4자리 + 랜덤 2자리 = 최대 10자
    const username = `u${vuId}${timestamp % 10000}${random.substring(0, 2)}`;

    const payload = JSON.stringify({
        username: username,
        birth: '1990-01-01',
        email: `test${vuId}_${timestamp}_${random}@test.com`,
        gender: genders[vuId % 2],
    });

    const res = http.post(`${BASE_URL}/api/v1/users/sign-up`, payload, {
        headers: { 'Content-Type': 'application/json' },
        tags: { name: 'sign_up' },
    });

    if (res.status === 200) {
        try {
            const body = JSON.parse(res.body);
            return body.data.id;
        } catch (e) {
            console.error(`VU ${vuId}: JSON parse error - ${e.message}`);
            return null;
        }
    }

    // 409 Conflict (중복)인 경우 재시도
    if (res.status === 409) {
        return retrySignUp(vuId, 1);
    }

    console.error(`Sign up failed: ${res.status} ${res.body}`);
    return null;
}

/**
 * 회원가입 재시도 (최대 3회)
 */
function retrySignUp(vuId, attempt) {
    if (attempt > 3) {
        console.error(`VU ${vuId}: Sign up failed after 3 retries`);
        return null;
    }

    const timestamp = Date.now();
    const random = Math.random().toString(36).substring(2, 8); // 6자리 랜덤
    const genders = ['MALE', 'FEMALE'];

    const username = `r${attempt}${vuId}${random.substring(0, 4)}`;

    const payload = JSON.stringify({
        username: username,
        birth: '1990-01-01',
        email: `retry${attempt}_${vuId}_${timestamp}_${random}@test.com`,
        gender: genders[vuId % 2],
    });

    const res = http.post(`${BASE_URL}/api/v1/users/sign-up`, payload, {
        headers: { 'Content-Type': 'application/json' },
        tags: { name: 'sign_up_retry' },
    });

    if (res.status === 200) {
        try {
            const body = JSON.parse(res.body);
            return body.data.id;
        } catch {
            return null;
        }
    }

    if (res.status === 409) {
        sleep(0.1); // 잠깐 대기 후 재시도
        return retrySignUp(vuId, attempt + 1);
    }

    console.error(`Sign up retry ${attempt} failed: ${res.status} ${res.body}`);
    return null;
}

/**
 * 상품 목록 조회 (타겟 API) - product-list-test.js와 동일한 파라미터 생성
 */
function getProductList() {
    const sort = selectSort();
    const brandId = getRandomBrandId();
    const page = selectPage();
    const size = 20;

    let url = `${BASE_URL}/api/v1/products?sort=${sort}&page=${page}&size=${size}`;
    if (brandId) {
        url += `&brandId=${brandId}`;
    }

    const res = http.get(url, {
        headers: {
            'Accept': 'application/json',
            'Content-Type': 'application/json',
        },
        tags: { name: 'product_list', sort: sort, hasBrandId: brandId ? 'yes' : 'no' },
    });

    // 타겟 API 메트릭 기록
    productListDuration.add(res.timings.duration);

    // HTTP 에러 체크 (4xx, 5xx)
    const isHttpSuccess = res.status >= 200 && res.status < 400;
    errorRate.add(!isHttpSuccess);

    // SLO 체크 (500ms 이내 응답)
    const meetsSlo = res.timings.duration < 500;
    sloFailRate.add(!meetsSlo);

    check(res, {
        'product_list: status 200': (r) => r.status === 200,
        'product_list: response has data': (r) => {
            try {
                const body = JSON.parse(r.body);
                return body.data !== undefined;
            } catch {
                return false;
            }
        },
        'product_list: response time < 500ms': (r) => r.timings.duration < 500,
    });

    return res;
}

/**
 * 상품 단일 조회
 */
function getProductDetail() {
    const productId = getRandomProductId();

    const res = http.get(`${BASE_URL}/api/v1/products/${productId}`, {
        tags: { name: 'product_detail' },
    });

    check(res, {
        'product_detail: status 200': (r) => r.status === 200,
    });

    return res;
}

/**
 * 유저 조회
 */
function getUser(userId) {
    const res = http.get(`${BASE_URL}/api/v1/users/${userId}`, {
        tags: { name: 'user_get' },
    });

    check(res, {
        'user_get: status 200': (r) => r.status === 200,
    });

    return res;
}

/**
 * 쿠폰 발급
 */
function issueCoupon(userId) {
    const couponId = getRandomCouponId();

    const res = http.post(`${BASE_URL}/api/v1/issued-coupons/${couponId}`, null, {
        headers: { 'X-USER-ID': String(userId) },
        tags: { name: 'coupon_issue' },
    });

    // 이미 발급된 쿠폰이면 실패할 수 있음 (정상)
    check(res, {
        'coupon_issue: status 200 or conflict': (r) =>
            r.status === 200 || r.status === 409 || r.status === 400,
    });

    return res;
}

/**
 * 발급된 쿠폰 목록 조회
 */
function getIssuedCoupons(userId) {
    const res = http.get(`${BASE_URL}/api/v1/issued-coupons?page=0&size=20`, {
        headers: { 'X-USER-ID': String(userId) },
        tags: { name: 'coupon_list' },
    });

    check(res, {
        'coupon_list: status 200': (r) => r.status === 200,
    });

    return res;
}

/**
 * 포인트 잔액 조회
 */
function getPointBalance(userId) {
    const res = http.get(`${BASE_URL}/api/v1/points`, {
        headers: { 'X-USER-ID': String(userId) },
        tags: { name: 'point_balance' },
    });

    check(res, {
        'point_balance: status 200': (r) => r.status === 200,
    });

    return res;
}

/**
 * 좋아요 토글
 */
function toggleLike(userId) {
    const productId = getRandomProductId();

    // 50% 확률로 추가/제거
    const method = Math.random() < 0.5 ? 'POST' : 'DELETE';

    const res = http.request(method, `${BASE_URL}/api/v1/like/products/${productId}`, null, {
        headers: { 'X-USER-ID': String(userId) },
        tags: { name: 'like_toggle' },
    });

    // 이미 좋아요 했거나 안했으면 실패할 수 있음 (정상)
    check(res, {
        'like_toggle: status 200 or conflict': (r) =>
            r.status === 200 || r.status === 409 || r.status === 400,
    });

    return res;
}

/**
 * 주문 생성
 */
function createOrder(userId) {
    // 1~3개 상품 주문
    const itemCount = randomIntBetween(1, 3);
    const items = [];

    for (let i = 0; i < itemCount; i++) {
        items.push({
            productId: getRandomProductId(),
            quantity: randomIntBetween(1, 2),
        });
    }

    const payload = JSON.stringify({
        items: items,
    });

    const res = http.post(`${BASE_URL}/api/v1/orders`, payload, {
        headers: {
            'Content-Type': 'application/json',
            'X-USER-ID': String(userId),
        },
        tags: { name: 'order_create' },
    });

    // 재고 부족 등으로 실패할 수 있음 (정상)
    check(res, {
        'order_create: status 200 or business error': (r) =>
            r.status === 200 || r.status === 400 || r.status === 409,
    });

    return res;
}

// ============================================================================
// 메인 테스트 함수
// ============================================================================

export default function () {
    const vuId = exec.vu.idInTest;

    // VU 시작 시 회원가입 (첫 iteration에서만)
    if (!vuState[vuId]) {
        const userId = signUp(vuId);
        if (!userId) {
            console.error(`VU ${vuId}: Failed to sign up, skipping...`);
            sleep(1);
            return;
        }
        vuState[vuId] = { userId: userId };
    }

    const userId = vuState[vuId].userId;

    // Weighted random으로 API 선택 및 호출
    const selectedApi = selectApi();

    switch (selectedApi) {
        case 'PRODUCT_LIST':
            getProductList();
            break;
        case 'PRODUCT_DETAIL':
            getProductDetail();
            break;
        case 'USER_GET':
            getUser(userId);
            break;
        case 'COUPON_LIST':
            getIssuedCoupons(userId);
            break;
        case 'POINT_BALANCE':
            getPointBalance(userId);
            break;
        case 'LIKE_TOGGLE':
            toggleLike(userId);
            break;
        case 'ORDER_CREATE':
            createOrder(userId);
            break;
        case 'COUPON_ISSUE':
            issueCoupon(userId);
            break;
    }

    // Think time (실제 사용자 시뮬레이션) - product-list-test.js와 동일
    sleep(Math.random() * 0.5 + 0.1); // 0.1 ~ 0.6초
}

// ============================================================================
// 테스트 종료 후 요약
// ============================================================================

export function handleSummary(data) {
    const durationValues = data.metrics.product_list_duration?.values || {};

    const p50 = durationValues.med;
    const p95 = durationValues['p(95)'];
    const p99 = durationValues['p(99)'];
    const avg = durationValues.avg;
    const max = durationValues.max;

    const totalRequests = data.metrics.http_reqs?.values?.count || 0;
    const totalDuration = data.state.testRunDurationMs / 1000;
    const overallTps = totalRequests / totalDuration;

    const httpErrorRate = data.metrics.errors?.values?.rate || 0;
    const sloViolationRate = data.metrics.slo_violations?.values?.rate || 0;

    const summary = {
        timestamp: new Date().toISOString(),
        test: 'mixed-workload-test',
        metrics: {
            product_list_duration: { p50, p95, p99, avg, max },
            http_reqs: { count: totalRequests, rate: overallTps },
            errors: { rate: httpErrorRate },
            slo_violations: { rate: sloViolationRate },
        },
        thresholds: data.thresholds,
    };

    const formatMs = (val) => (val != null ? `${val.toFixed(2)}ms` : 'N/A');

    console.log('\n' + '='.repeat(60));
    console.log('📊 Mixed Workload 테스트 결과 요약');
    console.log('='.repeat(60));
    console.log(`\n🎯 타겟 API (상품 목록 조회) 성능:`);
    console.log(`   p50: ${formatMs(p50)}`);
    console.log(`   p95: ${formatMs(p95)}`);
    console.log(`   p99: ${formatMs(p99)}`);
    console.log(`   avg: ${formatMs(avg)}`);
    console.log(`   max: ${formatMs(max)}`);
    console.log(`\n📈 처리량:`);
    console.log(`   전체 요청: ${totalRequests} requests`);
    console.log(`   전체 TPS: ${overallTps.toFixed(2)} req/s`);
    console.log(`\n❌ HTTP 에러율: ${(httpErrorRate * 100).toFixed(3)}%`);
    console.log(`⚠️  SLO 미달율 (>500ms): ${(sloViolationRate * 100).toFixed(1)}%`);
    console.log('\n' + '-'.repeat(60));
    console.log('SLO 달성 여부:');
    console.log(`   p50 < 100ms: ${p50 < 100 ? '✅ 달성' : '❌ 미달'}`);
    console.log(`   p95 < 300ms: ${p95 < 300 ? '✅ 달성' : '❌ 미달'}`);
    console.log(`   p99 < 500ms: ${p99 < 500 ? '✅ 달성' : '❌ 미달'}`);
    console.log(`   SLO 미달율 < 1%: ${sloViolationRate < 0.01 ? '✅ 달성' : '❌ 미달'}`);
    console.log('='.repeat(60));

    return {
        'summary.json': JSON.stringify(summary, null, 2),
        stdout: '',
    };
}