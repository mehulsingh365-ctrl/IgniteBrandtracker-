/* Ignite Product Library: reads data/products.json and draws the cards, filters, search and detail panel. */
(() => {
  "use strict";
  const $ = id => document.getElementById(id);
  const esc = s => String(s == null ? "" : s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const fold = s => String(s || "").toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
  const REPO = "mehulsingh365-ctrl/IgniteBrandtracker-";

  // Read the newest committed products.json (so edits on GitHub show up within a minute); fall back to the site's own copy.
  async function loadProducts() {
    try {
      const ctl = new AbortController(); const timer = setTimeout(() => ctl.abort(), 4000);
      const r = await fetch(`https://api.github.com/repos/${REPO}/commits/main`, { headers: { Accept: "application/vnd.github.sha" }, cache: "no-store", signal: ctl.signal });
      clearTimeout(timer);
      const sha = (await r.text()).trim();
      if (r.ok && /^[0-9a-f]{40}$/.test(sha)) {
        const d = await fetch(`https://raw.githubusercontent.com/${REPO}/${sha}/ignite/data/products.json`, { cache: "no-store" });
        if (d.ok) return await d.json();
      }
    } catch (e) { /* use the local copy */ }
    const res = await fetch("data/products.json", { cache: "no-store" });
    return await res.json();
  }

  // Simple placeholder icons by product type (no official images)
  const ICONS = {
    dropper: '<path d="M10 3h4v3h-4z"/><path d="M9 6h6v2l1 2v10a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V10l1-2z"/><path d="M8 13h8"/>',
    jar: '<rect x="5" y="7" width="14" height="4" rx="1"/><path d="M6 11h12v8a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1z"/>',
    tube: '<path d="M8 3h8l-1 3H9z"/><path d="M9 6h6l2 15H7z"/>',
    bottle: '<path d="M10 2h4v3h-4z"/><path d="M8 7a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v13a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1z"/><path d="M8 12h8"/>',
    spray: '<path d="M10 2h3v2h-3z"/><path d="M15 3h3M15 5l2.5 1"/><path d="M9 6h6v2l1 1v11a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1V9l1-1z"/>',
    vial: '<path d="M10 2h4v4h-4z"/><path d="M10 6h4v14a2 2 0 0 1-4 0z"/>',
    sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v3M12 19v3M2 12h3M19 12h3M4.9 4.9l2.1 2.1M17 17l2.1 2.1M4.9 19.1L7 17M17 7l2.1-2.1"/>'
  };
  function iconFor(p) {
    const c = fold(p.format || p.category);
    if (/sunscreen/.test(c)) return "sun";
    if (/vial/.test(c)) return "vial";
    if (/spray|pre-shampoo|leave-in|hair serum/.test(c)) return "spray";
    if (/shampoo|cleanser|micellar|make-up/.test(c)) return "bottle";
    if (/serum|eye/.test(c)) return "dropper";
    if (/mask|spot/.test(c)) return "tube";
    return "jar";
  }
  const PALETTE = ["#2f5d8a", "#2e7d5b", "#a57a2a", "#7a4e9c", "#b54848", "#0f5c5c", "#8a5a3c", "#4a6b2f", "#5c4a8a", "#3c6e8a", "#8a3c6b", "#6b6b2f"];
  // One colour per range so the grid can be scanned at a glance (generic colours, not brand assets)
  const RANGE_TONES = { "Minéral 89": "#2f6fb0", "Liftactiv": "#1f3a5f", "Neovadiol": "#b5677d", "Normaderm": "#2e8a6a", "Aqualia Thermal": "#2b9bb0",
    "Pureté Thermale": "#7fa7c9", "Capital Soleil": "#e08a2e", "Vichy Homme": "#4a4f57", "Dercos Anti-Dandruff": "#5a7d2f", "Dercos Psolution": "#7a6a3a",
    "Dercos Aminexil": "#8a2f3a", "Dercos Densi-Solutions": "#6b4a8a", "Dercos Neogenic": "#3c4a8a", "Dercos Kera-Solutions": "#a0603a",
    "Dercos Ultra-Soothing": "#4f8a8a", "Dercos Minéral Doux": "#5f8fb0", "Dercos Oil Control": "#3f7a4f", "Dercos Collagen 17": "#b0485f" };
  let RANGE_COLOR = {};

  const state = { q: "", brand: "All", range: "All", category: "All", concern: "All" };
  let PRODUCTS = [], META = {};

  const VERIFY = '<span class="lib-verify">[TO VERIFY]</span>';
  const needs = (p, key) => (p.to_verify || []).some(v => fold(v).startsWith(fold(key)));
  const show = (p, key, html) => (html && String(html).trim()) ? html : (needs(p, key) ? VERIFY : "");

  function haystack(p) {
    return fold([p.brand, p.range, p.name, p.name_en, p.category, p.format, (p.concerns || []).join(" "), p.usp, p.who_for,
      (p.ingredients || []).map(i => i.name + " " + i.what_it_does).join(" "), (p.claims || []).join(" ")].join(" "));
  }
  function matches(p, skip) {
    if (skip !== "brand" && state.brand !== "All" && p.brand !== state.brand) return false;
    if (skip !== "range" && state.range !== "All" && p.range !== state.range) return false;
    if (skip !== "category" && state.category !== "All" && p.category !== state.category) return false;
    if (skip !== "concern" && state.concern !== "All" && !(p.concerns || []).includes(state.concern)) return false;
    if (state.q) { const h = p._h; if (!fold(state.q).split(/\s+/).filter(Boolean).every(w => h.includes(w))) return false; }
    return true;
  }

  function chips(elId, key, values) {
    const pool = PRODUCTS.filter(p => matches(p, key));
    const count = v => pool.filter(p => key === "concern" ? (p.concerns || []).includes(v) : p[key] === v).length;
    const list = values.map(v => [v, count(v)]).filter(([v, n]) => n || v === state[key]);
    $(elId).innerHTML = [`<button data-f="${key}" data-v="All" aria-pressed="${state[key] === "All"}">All</button>`]
      .concat(list.map(([v, n]) => `<button data-f="${key}" data-v="${esc(v)}" aria-pressed="${state[key] === v}">${esc(v)} <small>${n}</small></button>`)).join("");
  }

  // Card visual: the product's own approved photo if one is set in products.json ("image"), otherwise a coloured tile with the pack shape
  function visual(p, big) {
    const col = RANGE_COLOR[p.range];
    const label = `<span class="lib-vis__range">${esc(p.range.replace(/^Dercos /, ""))}</span><span class="lib-vis__brand">${esc(p.brand)}</span>`;
    const tile = `<svg class="lib-vis__icon" viewBox="0 0 24 24" aria-hidden="true">${ICONS[iconFor(p)]}</svg>`;
    if (p.image) return `<span class="lib-vis lib-vis--photo${big ? " lib-vis--big" : ""}" style="--c:${col}">${tile}
      <img src="${esc(p.image)}" alt="${esc(p.name_en || p.name)}" loading="lazy" decoding="async" referrerpolicy="no-referrer"
        onerror="this.parentNode.classList.remove('lib-vis--photo');this.remove()">${label}</span>`;
    return `<span class="lib-vis${big ? " lib-vis--big" : ""}" style="--c:${col}">${tile}${label}</span>`;
  }
  function uniq(arr) { return [...new Set(arr)]; }
  function render() {
    const brands = uniq(PRODUCTS.map(p => p.brand));
    const ranges = uniq(PRODUCTS.filter(p => state.brand === "All" || p.brand === state.brand).map(p => p.range));
    if (state.range !== "All" && !ranges.includes(state.range)) state.range = "All";
    const cats = uniq(PRODUCTS.map(p => p.category)).sort();
    const concerns = uniq(PRODUCTS.flatMap(p => p.concerns || [])).sort();
    chips("fBrand", "brand", brands); chips("fRange", "range", ranges); chips("fCategory", "category", cats); chips("fConcern", "concern", concerns);

    const list = PRODUCTS.filter(p => matches(p));
    const filtered = state.q || ["brand", "range", "category", "concern"].some(k => state[k] !== "All");
    $("libCount").textContent = `${list.length} of ${PRODUCTS.length} products`;
    $("libClear").hidden = !filtered;
    $("libGrid").innerHTML = list.length ? list.map(p => `
      <button class="lib-card" data-id="${esc(p.id)}">
        ${visual(p)}
        <span class="lib-card__body"><span class="lib-card__range">${esc(p.brand === "Dercos" ? p.range : p.brand + " · " + p.range)}</span>
        <span class="lib-card__name">${esc(p.name_en || p.name)}</span>
        <span class="lib-card__tags"><span>${esc(p.format || p.category)}</span>${(p.concerns || []).slice(0, 2).map(c => `<span>${esc(c)}</span>`).join("")}</span>
        <span class="lib-card__usp">${esc(p.usp)}</span>
        ${(p.to_verify || []).length ? `<span class="lib-card__flag" title="Some details need checking">Some details to verify</span>` : ""}</span>
      </button>`).join("") : `<div class="empty">No product matches. Try another word or clear the filters.</div>`;
  }

  function detail(p) {
    const f = p.facts || {};
    const facts = [["Texture", show(p, "texture", esc(f.texture))], ["Sizes", show(p, "sizes", esc(f.sizes))], ["Refill", show(p, "refill", esc(f.refill))],
      ["Safety and testing", show(p, "tested", esc(f.tested))], ["How to use", esc(f.how_to_use || "")], ["Good to know", esc(f.other || "")]].filter(([, v]) => v);
    const ings = (p.ingredients || []).length
      ? `<ul class="lib-ing">${p.ingredients.map(i => `<li><strong>${esc(i.name)}</strong><span>${esc(i.what_it_does)}</span></li>`).join("")}</ul>`
      : `<p>${VERIFY} The official page doesn't explain the key ingredients.</p>`;
    const openPoints = (p.to_verify || []).length ? `<div class="lib-verifybox"><strong>To verify</strong><ul>${p.to_verify.map(v => `<li>${esc(v)}</li>`).join("")}</ul></div>` : "";
    $("drawerEyebrow").textContent = `${p.brand} · ${p.range}`;
    $("drawerBody").innerHTML = `
      ${visual(p, true)}
      <div class="lib-detail__top">
        <div><h3>${esc(p.name_en || p.name)}</h3><p class="muted small lib-detail__fr">${esc(p.name)}</p></div>
      </div>
      <div class="lib-card__tags lib-detail__tags"><span>${esc(p.format || p.category)}</span>${(p.concerns || []).map(c => `<span>${esc(c)}</span>`).join("")}</div>
      <div class="lib-detail__usp"><span class="eyebrow">USP</span><p>${esc(p.usp)}</p></div>
      <h4 class="lib-h">Who it's for</h4><p>${show(p, "who", esc(p.who_for))}</p>
      <h4 class="lib-h">Key ingredients</h4>${ings}
      <h4 class="lib-h">Key claims and how Vichy talks about it</h4>
      ${(p.claims || []).length ? `<ul class="lib-claims">${p.claims.map(c => `<li>${esc(c)}</li>`).join("")}</ul>` : `<p>${VERIFY}</p>`}
      ${needs(p, "claims") || needs(p, "clinical") || needs(p, "units") || needs(p, "headline") || needs(p, "exact") || needs(p, "unit") ? `<p class="small">${VERIFY} Some figures need checking on the source page (see below).</p>` : ""}
      ${facts.length ? `<h4 class="lib-h">Other facts</h4><table class="lib-facts">${facts.map(([k, v]) => `<tr><td>${k}</td><td>${v}</td></tr>`).join("")}</table>` : ""}
      ${openPoints}
      <p class="lib-source"><a href="${esc(p.source)}" target="_blank" rel="noopener">Official product page ↗</a><span>Checked ${esc(fmtDate(p.checked))}</span></p>
      <button class="link-more lib-copy" data-copy="${esc(p.id)}">Copy link to this product</button>
      ${p.image ? `<p class="lib-credit">Image © Vichy Laboratoires / L'Oréal, from vichy.fr.</p>` : ""}`;
    $("drawer").classList.add("is-open"); $("drawer").setAttribute("aria-hidden", "false");
    $("drawerBackdrop").hidden = false; $("drawerClose").focus();
    if (location.hash !== "#" + p.id) history.replaceState(null, "", "#" + p.id);
  }
  function closeDetail() {
    $("drawer").classList.remove("is-open"); $("drawer").setAttribute("aria-hidden", "true");
    $("drawerBackdrop").hidden = true;
    if (location.hash) history.replaceState(null, "", location.pathname + location.search);
  }
  const fmtDate = iso => { if (!iso) return ""; const d = new Date(iso + "T12:00:00"); return d.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" }); };

  function openFromHash() {
    const id = decodeURIComponent(location.hash.slice(1));
    const p = PRODUCTS.find(x => x.id === id);
    if (p) detail(p);
  }

  async function init() {
    $("menuBtn").addEventListener("click", () => { $("mobileMenu").hidden = !$("mobileMenu").hidden; });
    try {
      const data = await loadProducts();
      META = data; PRODUCTS = (data.products || []).map(p => Object.assign(p, { _h: haystack(p) }));
    } catch (e) {
      $("libGrid").innerHTML = `<div class="empty">The product list couldn't be loaded. Please refresh the page.</div>`; return;
    }
    uniq(PRODUCTS.map(p => p.range)).forEach((r, i) => { RANGE_COLOR[r] = RANGE_TONES[r] || PALETTE[i % PALETTE.length]; });
    const nV = PRODUCTS.filter(p => p.brand === "Vichy").length, nD = PRODUCTS.filter(p => p.brand === "Dercos").length;
        $("libMeta").textContent = `${PRODUCTS.length} products (${nV} Vichy, ${nD} Dercos) · source: ${META.source_site || "vichy.fr"} · last checked ${fmtDate(META.checked)}`;
    render();
    openFromHash();

    let t; $("libSearch").addEventListener("input", e => { clearTimeout(t); t = setTimeout(() => { state.q = e.target.value.trim(); render(); }, 120); });
    document.addEventListener("click", e => {
      const f = e.target.closest("[data-f]");
      if (f) { const k = f.dataset.f, v = f.dataset.v; state[k] = (state[k] === v && v !== "All") ? "All" : v; render(); return; }
      const c = e.target.closest(".lib-card");
      if (c) { detail(PRODUCTS.find(p => p.id === c.dataset.id)); return; }
      const cp = e.target.closest("[data-copy]");
      if (cp) {
        const url = location.origin + location.pathname + "#" + cp.dataset.copy;
        (navigator.clipboard ? navigator.clipboard.writeText(url) : Promise.reject()).then(() => { cp.textContent = "Link copied"; }, () => { cp.textContent = url; });
        return;
      }
      if (e.target.closest("#libClear")) { Object.assign(state, { q: "", brand: "All", range: "All", category: "All", concern: "All" }); $("libSearch").value = ""; render(); }
    });
    $("drawerClose").addEventListener("click", closeDetail);
    $("drawerBackdrop").addEventListener("click", closeDetail);
    document.addEventListener("keydown", e => { if (e.key === "Escape" && $("drawer").classList.contains("is-open")) closeDetail(); });
    window.addEventListener("hashchange", openFromHash);
  }
  init();
})();
