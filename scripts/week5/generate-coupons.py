#!/usr/bin/env python3
"""
쿠폰 시드 데이터 CSV 생성 스크립트

사용법:
    python generate-coupons.py

출력:
    coupons.csv - MySQL LOAD DATA INFILE 또는 DBeaver import용
"""

import csv
import random
from datetime import datetime

# 설정
NUM_COUPONS = 100
OUTPUT_FILE = "coupons.csv"

# 쿠폰 타입
DISCOUNT_TYPES = ["FIXED_AMOUNT", "RATE"]

# 쿠폰 이름 템플릿
COUPON_NAME_TEMPLATES = [
    "신규가입 {}원 할인",
    "첫 구매 {}원 할인", 
    "VIP 전용 {}원 할인",
    "시즌 세일 {}원 할인",
    "깜짝 할인 {}원",
    "주말 특가 {}원 할인",
    "회원 감사 {}원 할인",
    "브랜드위크 {}원 할인",
]

RATE_COUPON_NAME_TEMPLATES = [
    "신규가입 {}% 할인",
    "첫 구매 {}% 할인",
    "VIP 전용 {}% 할인",
    "시즌 세일 {}% 할인",
    "깜짝 {}% 할인",
    "주말 특가 {}% 할인",
    "회원 감사 {}% 할인",
    "브랜드위크 {}% 할인",
]

# 할인 금액 옵션 (FIXED_AMOUNT)
FIXED_AMOUNTS = [1000, 2000, 3000, 5000, 10000, 15000, 20000, 30000]

# 할인율 옵션 (RATE) - 퍼센트
RATE_VALUES = [5, 10, 15, 20, 25, 30]


def generate_coupon(coupon_id: int) -> dict:
    """단일 쿠폰 데이터 생성"""
    now = datetime.now().strftime("%Y-%m-%d %H:%M:%S.000000")
    
    discount_type = random.choice(DISCOUNT_TYPES)
    
    if discount_type == "FIXED_AMOUNT":
        discount_value = random.choice(FIXED_AMOUNTS)
        name_template = random.choice(COUPON_NAME_TEMPLATES)
        name = name_template.format(discount_value)
    else:  # RATE
        discount_value = random.choice(RATE_VALUES)
        name_template = random.choice(RATE_COUPON_NAME_TEMPLATES)
        name = name_template.format(discount_value)
    
    return {
        "id": coupon_id,
        "name": name,
        "discount_type": discount_type,
        "discount_value": discount_value,
        "created_at": now,
        "updated_at": now,
        "deleted_at": "",  # NULL
    }


def main():
    coupons = []
    
    for i in range(1, NUM_COUPONS + 1):
        coupon = generate_coupon(i)
        coupons.append(coupon)
    
    # CSV 컬럼 순서 (DDL 순서에 맞춤)
    fieldnames = [
        "id",
        "name", 
        "discount_type",
        "discount_value",
        "created_at",
        "updated_at",
        "deleted_at",
    ]
    
    with open(OUTPUT_FILE, "w", newline="", encoding="utf-8") as f:
        writer = csv.DictWriter(f, fieldnames=fieldnames)
        writer.writeheader()
        writer.writerows(coupons)
    
    print(f"✅ {OUTPUT_FILE} 생성 완료!")
    print(f"   - 쿠폰 수: {NUM_COUPONS}개")
    print(f"   - FIXED_AMOUNT: {sum(1 for c in coupons if c['discount_type'] == 'FIXED_AMOUNT')}개")
    print(f"   - RATE: {sum(1 for c in coupons if c['discount_type'] == 'RATE')}개")
    print()
    print("📥 MySQL import 명령어:")
    print(f"""
LOAD DATA LOCAL INFILE '{OUTPUT_FILE}'
INTO TABLE coupons
FIELDS TERMINATED BY ','
ENCLOSED BY '"'
LINES TERMINATED BY '\\n'
IGNORE 1 ROWS
(id, name, discount_type, discount_value, created_at, updated_at, @deleted_at)
SET deleted_at = NULLIF(@deleted_at, '');
    """)


if __name__ == "__main__":
    main()
