#!/usr/bin/env python3
"""
성능 테스트용 시드 데이터 CSV 생성 스크립트

생성되는 파일:
- brands.csv: 5,000개 브랜드
- products.csv: 100,000개 상품
- product_statistics.csv: 100,000개 상품 통계

사용법:
    python generate-seed-data.py

PostgreSQL에서 CSV 로드:
    COPY brands(id, name, created_at, updated_at) FROM '/path/to/brands.csv' DELIMITER ',' CSV HEADER;
    COPY products(id, brand_id, name, price, status, stock, created_at, updated_at) FROM '/path/to/products.csv' DELIMITER ',' CSV HEADER;
    COPY product_statistics(id, product_id, like_count, created_at, updated_at) FROM '/path/to/product_statistics.csv' DELIMITER ',' CSV HEADER;
    
    -- 시퀀스 업데이트 (COPY 후 필수)
    SELECT setval('brands_id_seq', (SELECT MAX(id) FROM brands));
    SELECT setval('products_id_seq', (SELECT MAX(id) FROM products));
    SELECT setval('product_statistics_id_seq', (SELECT MAX(id) FROM product_statistics));
"""

import csv
import random
from datetime import datetime, timedelta
from pathlib import Path

# 설정
NUM_BRANDS = 5_000
NUM_PRODUCTS = 100_000
OUTPUT_DIR = Path(__file__).parent

# 상품명 생성용 데이터
ADJECTIVES = [
    "프리미엄", "클래식", "모던", "빈티지", "캐주얼", "포멀", "스포티", "엘레강스",
    "심플", "럭셔리", "내추럴", "시크", "트렌디", "베이직", "유니크", "스타일리시"
]

PRODUCT_TYPES = [
    "티셔츠", "셔츠", "블라우스", "니트", "가디건", "자켓", "코트", "패딩",
    "청바지", "슬랙스", "스커트", "원피스", "점프수트", "반바지", "레깅스",
    "스니커즈", "로퍼", "부츠", "샌들", "힐", "백팩", "토트백", "크로스백",
    "모자", "스카프", "벨트", "시계", "선글라스", "목걸이", "귀걸이"
]

COLORS = [
    "블랙", "화이트", "그레이", "네이비", "베이지", "브라운", "카키", "버건디",
    "핑크", "레드", "블루", "그린", "옐로우", "오렌지", "퍼플", "아이보리"
]

# 브랜드명 생성용 데이터
BRAND_PREFIXES = [
    "더", "르", "라", "엘", "아", "오", "유", "이", "에", "앤"
]

BRAND_WORDS = [
    "스타일", "모드", "룩", "웨어", "패션", "클로젯", "드레스", "슈즈",
    "백", "악세서리", "컬렉션", "시즌", "트렌드", "하우스", "메종", "아뜰리에"
]

BRAND_SUFFIXES = [
    "서울", "코리아", "글로벌", "인터내셔널", "스튜디오", "랩", "팩토리", ""
]


def generate_timestamp(days_ago_max=365):
    """랜덤한 과거 타임스탬프 생성"""
    days_ago = random.randint(0, days_ago_max)
    hours_ago = random.randint(0, 23)
    minutes_ago = random.randint(0, 59)
    
    dt = datetime.now() - timedelta(days=days_ago, hours=hours_ago, minutes=minutes_ago)
    return dt.strftime("%Y-%m-%d %H:%M:%S")


def generate_brand_name(index):
    """유니크한 브랜드명 생성"""
    prefix = random.choice(BRAND_PREFIXES)
    word = random.choice(BRAND_WORDS)
    suffix = random.choice(BRAND_SUFFIXES)
    
    # 유니크성을 위해 인덱스 기반 변형 추가
    if index % 3 == 0:
        return f"{prefix}{word} {suffix}".strip()
    elif index % 3 == 1:
        return f"{word}{suffix} {index // 100 + 1}".strip()
    else:
        return f"{prefix}{word}{index % 100}".strip()


def generate_product_name():
    """상품명 생성"""
    adj = random.choice(ADJECTIVES)
    color = random.choice(COLORS)
    product_type = random.choice(PRODUCT_TYPES)
    return f"{adj} {color} {product_type}"


def generate_brands():
    """브랜드 CSV 생성"""
    filepath = OUTPUT_DIR / "brands.csv"
    
    with open(filepath, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "name", "created_at", "updated_at"])
        
        for i in range(1, NUM_BRANDS + 1):
            name = generate_brand_name(i)
            created_at = generate_timestamp(days_ago_max=730)  # 최대 2년 전
            updated_at = created_at  # 생성 시점과 동일
            
            writer.writerow([i, name, created_at, updated_at])
    
    print(f"✅ brands.csv 생성 완료: {NUM_BRANDS:,}개")
    return filepath


def generate_products():
    """상품 CSV 생성"""
    filepath = OUTPUT_DIR / "products.csv"
    
    # 상태별 분포: ACTIVE 95%, OUT_OF_STOCK 5%
    statuses = ["ACTIVE"] * 95 + ["OUT_OF_STOCK"] * 5
    
    with open(filepath, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "brand_id", "name", "price", "status", "stock", "created_at", "updated_at"])
        
        for i in range(1, NUM_PRODUCTS + 1):
            brand_id = random.randint(1, NUM_BRANDS)
            name = generate_product_name()
            price = random.randint(10, 500) * 1000  # 10,000 ~ 500,000원
            status = random.choice(statuses)
            
            # 재고: OUT_OF_STOCK이면 0, 아니면 1~100
            if status == "OUT_OF_STOCK":
                stock = 0
            else:
                stock = random.randint(1, 100)
            
            created_at = generate_timestamp(days_ago_max=365)
            updated_at = created_at
            
            writer.writerow([i, brand_id, name, price, status, stock, created_at, updated_at])
    
    print(f"✅ products.csv 생성 완료: {NUM_PRODUCTS:,}개")
    return filepath


def generate_product_statistics():
    """상품 통계 CSV 생성"""
    filepath = OUTPUT_DIR / "product_statistics.csv"
    
    with open(filepath, "w", newline="", encoding="utf-8") as f:
        writer = csv.writer(f)
        writer.writerow(["id", "product_id", "like_count", "created_at", "updated_at"])
        
        for i in range(1, NUM_PRODUCTS + 1):
            product_id = i
            # 좋아요 수: 대부분 적고, 일부만 많음 (파레토 분포 비슷하게)
            if random.random() < 0.1:  # 10%는 인기 상품
                like_count = random.randint(100, 10000)
            elif random.random() < 0.3:  # 30%는 중간
                like_count = random.randint(10, 100)
            else:  # 60%는 적음
                like_count = random.randint(0, 10)
            
            created_at = generate_timestamp(days_ago_max=365)
            updated_at = created_at
            
            writer.writerow([i, product_id, like_count, created_at, updated_at])
    
    print(f"✅ product_statistics.csv 생성 완료: {NUM_PRODUCTS:,}개")
    return filepath


def main():
    print("🚀 시드 데이터 생성 시작...")
    print(f"   - 브랜드: {NUM_BRANDS:,}개")
    print(f"   - 상품: {NUM_PRODUCTS:,}개")
    print(f"   - 상품 통계: {NUM_PRODUCTS:,}개")
    print()
    
    OUTPUT_DIR.mkdir(parents=True, exist_ok=True)
    
    generate_brands()
    generate_products()
    generate_product_statistics()
    
    print()
    print("🎉 모든 시드 데이터 생성 완료!")
    print()
    print("📌 PostgreSQL에서 데이터 로드 방법:")
    print("""
    -- 1. 기존 데이터 삭제 (필요시)
    TRUNCATE brands, products, product_statistics RESTART IDENTITY CASCADE;
    
    -- 2. CSV 데이터 로드
    COPY brands(id, name, created_at, updated_at) 
    FROM '/path/to/brands.csv' DELIMITER ',' CSV HEADER;
    
    COPY products(id, brand_id, name, price, status, stock, created_at, updated_at) 
    FROM '/path/to/products.csv' DELIMITER ',' CSV HEADER;
    
    COPY product_statistics(id, product_id, like_count, created_at, updated_at) 
    FROM '/path/to/product_statistics.csv' DELIMITER ',' CSV HEADER;
    
    -- 3. 시퀀스 업데이트 (중요!)
    SELECT setval('brands_id_seq', (SELECT MAX(id) FROM brands));
    SELECT setval('products_id_seq', (SELECT MAX(id) FROM products));
    SELECT setval('product_statistics_id_seq', (SELECT MAX(id) FROM product_statistics));
    """)


if __name__ == "__main__":
    main()
