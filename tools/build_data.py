"""학교기본정보 CSV + 학교 위치(좌표) CSV -> schools.js
사용: python tools/build_data.py   (data/ 폴더의 최신 CSV를 자동으로 사용)
"""
import collections, csv, io, json, re, sys
from pathlib import Path

sys.stdout.reconfigure(encoding="utf-8")
ROOT = Path(__file__).resolve().parent.parent
DATA = ROOT / "data"


def read_csv(path):
    raw = path.read_bytes()
    for enc in ("utf-8-sig", "cp949"):
        try:
            return list(csv.DictReader(io.StringIO(raw.decode(enc))))
        except UnicodeDecodeError:
            pass
    raise SystemExit(f"인코딩을 알 수 없습니다(DRM 여부 확인): {path.name}")


def squash(s):
    return re.sub(r"\s", "", s or "")


def clean(s):
    return re.sub(r"\s+", " ", (s or "").replace("\u3000", " ")).strip()


def sigungu(addr):
    p = clean(addr).split(" ")
    if len(p) > 1 and p[0] == p[1]:  # "서울특별시 서울특별시 도봉구"처럼 시도가 반복된 주소
        p = p[1:]
    if len(p) < 2 or not re.search(r"[시군구]$", p[1]):
        return ""
    if p[1].endswith("시") and len(p) > 2 and re.search(r"^[가-힣]+구$", p[2]):
        return p[1] + " " + p[2]
    return p[1]


def road(addr):
    """도로명 + 건물번호만. 구 이름이 바뀐 지역(행정구역 개편)을 연결할 때 사용"""
    m = re.search(r"([가-힣0-9A-Za-z.·]+(?:로|길))\s*((?:지하)?\d+(?:-\d+)?)", re.sub(r"([로길])\s+(\d+(?:번|번가|번다|번나)?길)", r"\1\2", clean(addr)))
    return m.group(1) + m.group(2) if m else ""


def phone(s):
    s = clean(s)
    return s if len(re.sub(r"\D", "", s)) >= 8 and "1111-1111" not in s and "111-1111" not in s else ""


def homepage(s):
    s = clean(s)
    if not s or re.fullmatch(r"https?:/*", s, re.I):
        return ""
    if not re.match(r"https?://", s, re.I):
        s = "http://" + s
    return s if re.match(r"https?://[^\s/]+\.[^\s]+$", s, re.I) else ""


LEVEL = {"초등학교": 0, "중학교": 1, "고등학교": 2, "특수학교": 3}
SHORT = {"서울특별시": "서울", "경기도": "경기", "인천광역시": "인천", "부산광역시": "부산", "대구광역시": "대구",
         "대전광역시": "대전", "울산광역시": "울산", "세종특별자치시": "세종", "강원특별자치도": "강원", "충청북도": "충북",
         "충청남도": "충남", "전북특별자치도": "전북", "전남광주통합특별시(광주)": "광주", "전남광주통합특별시(전남)": "전남",
         "경상북도": "경북", "경상남도": "경남", "제주특별자치도": "제주"}

src = sorted(DATA.glob("학교기본정보_*.csv"))[-1]
schools = read_csv(src)
places = read_csv(DATA / "초중등학교위치_좌표.csv")
by_name = collections.defaultdict(list)
for p in places:
    by_name[squash(p["학교명"])].append(p)


def edu_group(name):
    """교육청 이름 -> 비교용 시도. 전남·광주 통합 전후 이름을 함께 처리"""
    for k in ("서울", "경기", "인천", "부산", "대구", "대전", "울산", "세종", "강원", "제주"):
        if name.startswith(k):
            return k
    if re.match(r"전남|전라남|광주", name):
        return "전남광주"
    for a, b in (("전북", "전북"), ("전라북", "전북"), ("충청북", "충북"), ("충청남", "충남"), ("경상북", "경북"), ("경상남", "경남")):
        if name.startswith(a):
            return b
    return name


stat, miss, unmatched = collections.Counter(), collections.Counter(), []


def locate(s):
    cand = [p for p in by_name.get(squash(s["학교명"]), []) if edu_group(p["시도교육청명"]) == edu_group(s["시도교육청명"])]
    if s["학교종류명"] in LEVEL and s["학교종류명"] != "특수학교":
        cand = [p for p in cand if p["학교급구분"] == s["학교종류명"]]
    addr = squash(s["도로명주소"])
    hit = [p for p in cand if addr and squash(p["소재지도로명주소"]) == addr]
    how = "이름+주소"
    if not hit:
        sg = sigungu(s["도로명주소"])
        hit = [p for p in cand if sg and sg in clean(p["소재지도로명주소"])]
        how = "이름+시군구"
        if len(hit) != 1:
            rd = road(s["도로명주소"])
            hit = [p for p in cand if rd and road(p["소재지도로명주소"]) == rd]
            how = "이름+도로명"
        if len(hit) != 1:
            return None, "없음"
    try:
        lat, lon = float(hit[0]["위도"]), float(hit[0]["경도"])
    except ValueError:
        return None, "없음"
    if not (32.5 < lat < 39 and 124 < lon < 132):
        return None, "좌표 이상"
    return (round(lat, 5), round(lon, 5)), how


dicts = {k: [] for k in ("sido", "sgg", "kind", "found", "org", "hs", "spec")}


def idx(key, value):
    d = dicts[key]
    if value not in d:
        d.append(value)
    return d.index(value)


rows, seen = [], set()
for s in schools:
    if s["시도명"] == "재외한국학교":
        continue
    lv = LEVEL.get(s["학교종류명"], 4)
    code = clean(s["행정표준코드"])
    key = (s["시도교육청코드"], code or s["학교명"], s["학교종류명"], s["학교명"])
    if key in seen:
        continue
    seen.add(key)
    pos, how = locate(s)
    if lv < 4:
        stat[how] += 1
        if not pos:
            miss[s["학교종류명"]] += 1
            unmatched.append(f"{s['학교명']} | {s['도로명주소']} | 같은 이름 {len(by_name.get(squash(s['학교명']), []))}")
    detail = re.search(r"\(([^)]*)\)\s*$", clean(s["도로명상세주소"]))
    rows.append([
        s["시도교육청코드"], code, clean(s["학교명"]).replace("?", "·"), lv,
        idx("sido", SHORT[s["시도명"]]), idx("sgg", sigungu(s["도로명주소"])), idx("kind", clean(s["학교종류명"])),
        idx("found", clean(s["설립명"])), {"남": 1, "여": 2}.get(s["남녀공학구분명"], 0),
        idx("hs", clean(s["고등학교구분명"])), idx("spec", clean(s["특수목적고등학교계열명"])),
        {"전기": 1, "후기": 2, "전후기": 3}.get(s["입시전후기구분명"], 0) if lv == 2 else 0,
        {"주간": 0, "야간": 1, "주야간": 2}.get(s["주야구분명"], 0),
        clean(s["도로명주소"]), clean(detail.group(1)) if detail else "",
        phone(s["전화번호"]), homepage(s["홈페이지주소"]), idx("org", clean(s["관할조직명"])),
        clean(s["설립일자"]), clean(s["개교기념일"]),
        pos[0] if pos else 0, pos[1] if pos else 0,
    ])

m = re.search(r"(\d{4})년(\d{2})월(\d{2})일", src.name)
out = {"date": "-".join(m.groups()) if m else "", "posDate": max(p["데이터기준일자"] for p in places), "dict": dicts, "rows": rows}
(ROOT / "schools.js").write_text("window.SCHOOL_DATA=" + json.dumps(out, ensure_ascii=False, separators=(",", ":")) + ";\n", encoding="utf-8")

print("원본", len(schools), "-> 출력", len(rows), "| 크기", round((ROOT / "schools.js").stat().st_size / 1e6, 2), "MB")
print("학교급(초,중,고,특수,기타)", [sum(r[3] == i for r in rows) for i in range(5)])
print("좌표 연결(초중고특수)", dict(stat), "| 좌표 없음", dict(miss))
if "-v" in sys.argv:
    print(*unmatched, sep="\n")
