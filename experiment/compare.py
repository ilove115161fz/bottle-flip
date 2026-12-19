"""Расчёт результатов по трём журналам. Требуется Python 3.8 или новее."""
import csv
from math import comb, sqrt
from pathlib import Path

ROOT = Path(__file__).resolve().parent
N = 50


def load_series(volume):
    with (ROOT / f"{volume}ml-timestamps.csv").open(encoding="utf-8-sig", newline="") as f:
        rows = list(csv.DictReader(f, delimiter=";"))
    assert len(rows) >= N
    for i, row in enumerate(rows, 1):
        assert int(row["Попытка"]) == i and int(row["Объём, мл"]) == volume
        assert row["Группа"] == ("Первые 50" if i <= N else "Дополнительные")
        assert row["Результат"] in {"Успех", "Неудача"}
    return [r["Результат"] == "Успех" for r in rows]


def wilson(k, n, z=1.96):
    p = k / n
    a = p + z*z / (2*n)
    b = z * sqrt((p*(1-p) + z*z / (4*n)) / n)
    return (a-b)/(1+z*z/n), (a+b)/(1+z*z/n)


def fisher(a, b, n=N):
    """Двусторонний точный тест для двух групп одинаковой численности."""
    k = a + b
    observed = comb(n, a) * comb(n, b)
    weights = (comb(n, i) * comb(n, k-i)
               for i in range(max(0, k-n), min(n, k)+1))
    return sum(w for w in weights if w <= observed) / comb(2*n, k)


def compare(counts):
    tests = sorted((fisher(counts[135], counts[v]), v) for v in (100, 180))
    adjusted = 0
    for i, (p, v) in enumerate(tests):
        adjusted = min(1, max(adjusted, (len(tests)-i) * p))
        print(f"135 vs {v}: Fisher p={p:.6f}, Holm p={adjusted:.6f}")


if __name__ == "__main__":
    counts = {}
    for volume in (100, 135, 180):
        outcomes = load_series(volume)
        k = counts[volume] = sum(outcomes[:N])
        low, high = wilson(k, N)
        print(f"{volume} ml: {k}/{N} ({k/N:.2%}), Wilson 95% [{low:.2%}, {high:.2%}], "
              f"total {sum(outcomes)}/{len(outcomes)} ({sum(outcomes)/len(outcomes):.2%})")
        print("Wins:", [i for i, win in enumerate(outcomes, 1) if win])
    compare(counts)
    print("Sensitivity: 180 ml, #41 counted as success")
    counts[180] += int(not load_series(180)[40])
    compare(counts)
