"""
Learning feed: industry news on skincare, dermatology and beauty, for learning.

Collects recent articles from Google News (English and French), Bing News and beauty
trade press RSS feeds (free, public, no key). Each article is sorted into a type with fixed
word rules (no AI) and tagged with the key terms from data/learning_glossary.json.
Runs on GitHub Actions every few hours.

Writes data/learning.csv (last 45 days) and data/status/learning.json.
"""
import csv, json, os, re, sys, time, urllib.parse
from datetime import datetime, timedelta, timezone

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from update_news import fetch, get, parse, norm, looks_french, TRADE_FEEDS, BING, PARIS  # same proven fetching code

ROOT = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
OUT = os.path.join(ROOT, "data", "learning.csv")
STATUS = os.path.join(ROOT, "data", "status", "learning.json")
QUERIES = os.path.join(ROOT, "scripts", "learning_queries.json")
GLOSSARY = os.path.join(ROOT, "data", "learning_glossary.json")
FIELDS = ["date", "time", "category", "tags", "title", "snippet", "source", "language", "link"]
KEEP_DAYS = 45
MAX_ROWS = 400
EDITION = {"en": "hl=en-GB&gl=GB&ceid=GB:en", "fr": "hl=fr&gl=FR&ceid=FR:fr"}

# An article must be about skin, dermatology or the beauty industry
CONTEXT = ["skin", "derm", "cosmet", "beauty", "beaute", "sunscreen", "spf", "serum", "moisturi", "acne", "eczema",
           "rosacea", "psoriasis", "peau", "soin", "creme", "skincare", "l oreal", "loreal", "estee lauder", "beiersdorf",
           "pierre fabre", "galderma", "shiseido", "kenvue", "naos", "bioderma", "vichy", "roche posay", "cerave", "avene",
           "eucerin", "the ordinary", "deciem", "nivea", "neutrogena", "cetaphil", "sephora", "ulta", "pharmacie",
           "hair loss", "scalp", "retinol", "collagen", "hyaluron", "peptide", "aesthetic", "esthetique"]

# Shopping and listicle noise: not useful for learning about the industry
NOISE = [r"\bdeals?\b.*\b(today|now|week)", r"\bbest\b.*\b(deals|to buy|on amazon)", r"\b\d+\s?% off\b", r"\bcoupon",
         r"\bpromo code", r"\bblack friday\b", r"\bcyber monday\b", r"\bprime day\b", r"\bon sale\b", r"\bbon plan",
         r"\bsoldes\b", r"\bcode promo", r"^i tried\b", r"\bhoroscope", r"\brecipe\b", r"\bshop (the|our)\b",
         r"\bgift guide\b", r"\bstocking stuffers?\b", r"\bdupe(s)? for\b", r"\bunder \$\d+", r"\bmoins de \d+ ?(euros|€)",
         # paid market-research press releases ("market to reach $X by 2035")
         r"\bmarket (size|share|report|forecast|analysis|research|outlook|insights?)\b", r"\bmarket to (reach|hit|grow|surpass|witness)",
         r"\b(forecast|outlook|growth) (to|till|through|until) 20[3-4]\d", r"\bto 20[3-4]\d\b", r"\bby 20[3-4]\d\b", r"\bcagr\b",
         r"\bjusqu.(en|à) 20[3-4]\d",
         # gift lists, listicles and stock tips
         r"(à|a) offrir\b", r"\bcoffrets?\b", r"\bid[eé]es? cadeaux?", r"\bgifts? (for|under|ideas)\b", r"\beditors? (love|recommend|picks?)",
         r"^(the )?(\d+ )?best\b", r"\btop \d+\b.*\b(products|brands|picks|buys)\b", r"\bwe tested\b", r"\bwould be worth\b",
         r"\bstocks? to (buy|watch)", r"\bprice target", r"\b(buy|sell|hold) rating"]

# Sources that mostly publish paid market-research releases or company blogs
BLOCK_SOURCES = ["indexbox", "openpr", "ein presswire", "einpresswire", "fortune business insights", "perfectcorp", "newsbreak",
                 "market research future", "marketsandmarkets", "grand view research", "precedence research", "towards healthcare",
                 "data bridge", "custom market insights", "market.us", "coherent market", "persistence market", "allied market",
                 "the business research company", "openpr.com", "barchart"]
PER_SOURCE_MAX = 15  # keep the feed varied (beauty trade press may keep up to 80)

# Article types, checked in this order; the first that matches wins
CATEGORIES = [
    ("Partnerships & deals", [r"\bacqui", r"\bmerger", r"\bmerges?\b", r"\btakeover", r"\bpartner", r"\bcollab", r"\bteams? up",
                              r"\bjoint venture", r"\btie[- ]?up", r"\bstake\b", r"\binvest(s|ed|ment|ments|or|ors)\b", r"\bfunding", r"\braised?\b.*\b(million|billion|funding|round)", r"\bdeal\b",
                              r"\blicens", r"\bbuys?\b", r"\bsells?\b.*\b(brand|business|unit)", r"\bdivest",
                              r"\brach[eè]t", r"\brachat", r"\bpartenari", r"\bs.associe", r"\bcession", r"\balliance"]),
    ("Regulation & safety", [r"\bregulat", r"\bban(s|ned)?\b", r"\bfda\b", r"\bsccs\b", r"\bmocra\b", r"\brecall", r"\blawsuit",
                             r"\bsued?\b", r"\bcompliance", r"\bwarning", r"\bsafety", r"\btoxic", r"\bbenzene", r"\bpfas",
                             r"\bmicroplastic", r"\bgreen claims", r"\br[eé]glement", r"\binterdi", r"\brappel", r"\bcontamin"]),
    ("Innovation & science", [r"\bstud(y|ies)\b", r"\bresearch", r"\bclinical", r"\bscientist", r"\bpatent", r"\bbiotech",
                              r"\btechnolog", r"\bartificial intelligence\b", r"\bai\b", r"\binnovat", r"\bbreakthrough",
                              r"\bdiscover", r"\bmolecule", r"\bmicrobiome", r"\bexosome", r"\bfermentation", r"\blab[- ]grown",
                              r"\bdevice", r"\bdiagnos", r"\bdermatologists? (say|warn|explain)", r"\b[eé]tude", r"\brecherche",
                              r"\bbrevet", r"\bscientifique", r"\bnouvelle technologie"]),
    ("New launches", [r"\blaunch", r"\bunveil", r"\bintroduc", r"\bdebut", r"\bnew (range|line|collection|product|serum|cream|formula|sunscreen)",
                      r"\brolls? out", r"\barriv", r"\bdrops? (a|its|new)\b", r"\bexpands?\b.*\b(range|line|into)", r"\blance\b", r"\blancement",
                      r"\bnouveau", r"\bnouvelle", r"\bsortie"]),
    ("Market & trends", [r"\btrend", r"\bmarket", r"\bsales\b", r"\bgrowth", r"\bgrew\b", r"\brevenue", r"\bresults\b", r"\bquarter",
                         r"\bconsumer", r"\bshopper", r"\breport\b", r"\bsurvey", r"\bgen z\b", r"\bforecast", r"\bindustry",
                         r"\btendance", r"\bmarch[eé]\b", r"\bventes\b", r"\bcroissance", r"\bchiffre d.affaires", r"\bconsommat"]),
]
OTHER = "Insights & explainers"


def load_glossary():
    g = json.load(open(GLOSSARY, encoding="utf-8"))
    out = []
    for t in g["terms"]:
        pats = []
        for m in t["match"]:
            m = norm(m)
            pats.append(re.compile(r"(?<![a-z0-9])" + re.escape(m) + (r"" if len(m) > 6 else r"(?![a-z0-9])")))
        out.append((t["name"], pats))
    return out


def classify(title, snippet=""):
    """Type from the headline first; the summary is used only when the headline gives no clue."""
    for text in (title, title + " " + snippet):
        t = " " + text.lower() + " "
        for name, pats in CATEGORIES:
            if any(re.search(p, t) for p in pats):
                return name
    return OTHER


def tags_for(text, glossary):
    t = " " + norm(text) + " "
    return [name for name, pats in glossary if any(p.search(t) for p in pats)][:5]


def relevant(text, source=""):
    if any(b in norm(source) for b in (norm(x) for x in BLOCK_SOURCES)):
        return False
    t = " " + norm(text) + " "
    if not any(w in t for w in CONTEXT):
        return False
    low = text.lower()
    return not any(re.search(p, low) for p in NOISE)


def snippet_of(it):
    d = it.get("desc", "")
    if not d or norm(d).startswith(norm(it["title"])[:40]):
        return ""  # Google News summaries only repeat the headline
    d = re.sub(r"\s*(The post|Read more|Lire la suite|Continue reading).*$", "", d)
    return (d[:257].rsplit(" ", 1)[0] + "…") if len(d) > 260 else d


def write_status(ok, items, message):
    with open(STATUS, "w", encoding="utf-8") as f:
        json.dump({"source": "Learning feed", "engine": "cloud", "schedule": "Every 3 hours",
                   "last_run": datetime.now(timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ"),
                   "ok": ok, "items": items, "message": message}, f, indent=1, ensure_ascii=False)


def main():
    queries = json.load(open(QUERIES, encoding="utf-8"))
    glossary = load_glossary()
    existing = []
    if os.path.exists(OUT):
        with open(OUT, newline="", encoding="utf-8") as f:
            existing = list(csv.DictReader(f))
    # Re-check saved articles with today's rules, so rule changes also clean up older rows
    existing = [dict(r, category=classify(r["title"], r.get("snippet", "")),
                     tags="|".join(tags_for(r["title"] + " " + r.get("snippet", ""), glossary)))
                for r in existing if relevant(r["title"] + " " + r.get("snippet", ""), r.get("source", ""))]
    seen = {norm(r["title"])[:70] for r in existing}
    recent = datetime.now(PARIS) - timedelta(days=21)
    counts = {"google": 0, "bing": 0, "trade": 0}
    answered = {"google": 0, "bing": 0, "trade": 0}
    tried = {"google": 0, "bing": 0, "trade": 0}

    def add(it, kind):
        if it["dt"] < recent or not it["title"]:
            return
        key = norm(it["title"])[:70]
        text = it["title"] + " " + it.get("desc", "")
        if key in seen or not relevant(text, it["source"]):
            return
        seen.add(key)
        existing.append({"date": it["dt"].date().isoformat(), "time": it["dt"].strftime("%H:%M"),
                         "category": classify(it["title"], snippet_of(it)), "tags": "|".join(tags_for(text, glossary)),
                         "title": it["title"], "snippet": snippet_of(it), "source": it["source"],
                         "language": "fr" if looks_french(text) else "en", "link": it["link"]})
        counts[kind] += 1

    # 1) Beauty trade press first: richest summaries, all industry news
    for name, url in TRADE_FEEDS:
        tried["trade"] += 1
        try:
            items = parse(get(url), name); answered["trade"] += 1
        except Exception as e:
            print(f"! {name}: {type(e).__name__}"); continue
        for it in items:
            add(it, "trade")
    # 2) Bing News (has summaries)
    for q in queries.get("bing", []):
        for lang in ("en", "fr"):
            tried["bing"] += 1
            try:
                items = parse(get(BING.format(q=urllib.parse.quote(q), lang=lang))); answered["bing"] += 1
            except Exception as e:
                print(f"! Bing {q} {lang}: {type(e).__name__}"); continue
            for it in items:
                add(it, "bing")
    # 3) Google News searches
    for lang in ("en", "fr"):
        for q in queries.get(lang, []):
            tried["google"] += 1
            try:
                items = parse(fetch(q, EDITION[lang])); answered["google"] += 1
            except Exception as e:
                print(f"! Google {q}: {type(e).__name__}"); continue
            for it in items:
                add(it, "google")

    cutoff = (datetime.now(PARIS) - timedelta(days=KEEP_DAYS)).date().isoformat()
    rows, per_source = [], {}
    for r in sorted([r for r in existing if r["date"] >= cutoff], key=lambda r: (r["date"], r["time"]), reverse=True):
        src = norm(r.get("source", ""))
        per_source[src] = per_source.get(src, 0) + 1
        trade = any(norm(name) in src for name, _ in TRADE_FEEDS) or src in ("cosmetics business", "personal care insights", "cosmetics toiletries", "beautymatter", "happi", "the business of fashion")
        if per_source[src] <= (80 if trade else PER_SOURCE_MAX):
            rows.append(r)
    rows = rows[:MAX_ROWS]
    with open(OUT, "w", newline="", encoding="utf-8") as f:
        w = csv.DictWriter(f, fieldnames=FIELDS)
        w.writeheader()
        w.writerows(rows)
    added = sum(counts.values())
    ok = sum(answered.values()) > 0
    msg = (f"{added} new articles (trade press {counts['trade']}, Bing {counts['bing']}, Google News {counts['google']}). "
           f"Sources answering: trade press {answered['trade']}/{tried['trade']}, Bing {answered['bing']}/{tried['bing']}, "
           f"Google {answered['google']}/{tried['google']}")
    if not ok:
        msg = "No source answered this time; showing articles saved earlier"
    write_status(ok, len(rows), msg)
    print(msg, f"| kept {len(rows)}")


if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        write_status(False, 0, f"Failed: {type(e).__name__}")
        raise
