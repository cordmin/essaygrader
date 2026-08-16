"""키별 분당 요청 한도(rpm_per_key) 동작 검증 자체 점검"""

import time
from grader_pipeline import DoveGreyGrader


def test_rpm_limit():
    grader = DoveGreyGrader(api_keys=["k1", "k2"], rpm_per_key=3)
    # 실제 API 호출 없이 한도 로직만 검증하기 위해 가짜 클라이언트 주입
    grader._clients = {"k1": "client1", "k2": "client2"}

    # 키 2개 × 3회 = 6회는 대기 없이 즉시 발급되어야 한다
    start = time.time()
    used = [grader._get_next_client() for _ in range(6)]
    assert time.time() - start < 1, "한도 내 요청인데 대기가 발생했다"
    assert used.count("client1") == 3 and used.count("client2") == 3, f"키 분배 불균형: {used}"

    # 7번째는 한도 초과 → 60초 창이 풀릴 때까지 대기해야 한다 (대기 진입만 확인)
    grader.rpm_per_key = 3
    with_lock_usage = grader._usage["k1"]
    assert len(with_lock_usage) == 3

    # 60초 이전 기록을 강제로 만료시키면 다시 즉시 발급된다
    old = time.time() - 61
    for key in grader._usage:
        grader._usage[key] = type(grader._usage[key])([old] * 3)
    start = time.time()
    assert grader._get_next_client() in ("client1", "client2")
    assert time.time() - start < 1, "만료된 기록인데 대기가 발생했다"

    # 키가 없으면 None
    empty = DoveGreyGrader(api_keys=[], rpm_per_key=3)
    assert empty._get_next_client() is None

    print("OK: 분당 한도 로직 정상")


if __name__ == "__main__":
    test_rpm_limit()
