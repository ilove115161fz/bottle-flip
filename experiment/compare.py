"""Расчёт результатов по трём журналам и сводке повторных серий. Требуется Python 3.8 или новее."""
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


def load_additional():
    """Числа из сводки автора. Для новых записей нет поштучной разметки."""
    counts = {}
    with (ROOT / "additional.csv").open(encoding="utf-8-sig", newline="") as f:
        for row in csv.DictReader(f):
            volume, n, wins = (int(row[key]) for key in ("ml", "throws", "wins"))
            if volume in counts or not 0 <= wins <= n or n == 0:
                raise ValueError(row)
            counts[volume] = (wins, n)
    if set(counts) != {100, 135, 180}:
        raise ValueError("Проверьте объёмы повторных серий")
    return counts


def fisher(left, right):
    """Двусторонний точный тест для серий произвольной длины."""
    (a, n), (b, m) = left, right
    k = a + b
    observed = comb(n, a) * comb(m, b)
    weights = (comb(n, i) * comb(m, k-i)
               for i in range(max(0, k-m), min(n, k)+1))
    return sum(w for w in weights if w <= observed) / comb(n+m, k)


def compare(label, counts):
    print(label)
    for v, (k, n) in sorted(counts.items()):
        low, high = wilson(k, n)
        print(f"{v} ml: {k}/{n} ({k/n:.2%}), Wilson 95% [{low:.2%}, {high:.2%}]")
    tests = sorted((fisher(counts[135], counts[v]), v) for v in (100, 180))
    adjusted = 0
    for i, (p, v) in enumerate(tests):
        adjusted = min(1, max(adjusted, (len(tests)-i) * p))
        print(f"135 vs {v}: Fisher p={p:.9g}, Holm p={adjusted:.9g}")


if __name__ == "__main__":
    initial, full = {}, {}
    for v in (100, 135, 180):
        outcomes = load_series(v)
        initial[v] = (sum(outcomes[:N]), N)
        full[v] = (sum(outcomes), len(outcomes))
        print(v, "Wins:", [i for i, win in enumerate(outcomes, 1) if win])
    additional = load_additional()
    # Первые 50 бросков уже включены в полные записи.
    combined = {v: (k + additional[v][0], n + additional[v][1])
                for v, (k, n) in full.items()}
    compare("Первые 50 бросков каждого исходного ролика", initial)
    alternative = initial.copy()
    alternative[180] = (initial[180][0] + int(not load_series(180)[40]), N)
    compare("Если засчитать бросок № 41 при 180 мл", alternative)
    compare("Исходные записи целиком", full)
    compare("Новые серии", additional)
    compare("Все шесть записей", combined)
