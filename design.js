// Design-Umschalter: "Modernes Design" (hell, blau, IBM Plex Sans) <-> "Klassisches Design" (Sandstein/Messing).
// Gleiche Datei in Kassenapp und Dienstplan-App. Die Wahl wird im Browser gemerkt.
(function () {
  var KEY = "kb_design";
  var wahl = "modern";
  try { wahl = localStorage.getItem(KEY) || "modern"; } catch (e) { /* ignorieren */ }
  var root = document.documentElement;
  function anwenden(w) {
    wahl = w;
    root.classList.toggle("design-modern", w === "modern");
    var m = document.querySelector('meta[name="theme-color"]');
    if (m) m.setAttribute("content", w === "modern" ? "#1a3d5c" : "#263c2b");
    var b = document.getElementById("designToggle");
    if (b) b.textContent = w === "modern" ? "🎫 Klassisches Design" : "🚃 Modernes Design";
  }
  root.classList.toggle("design-modern", wahl === "modern");

  var font = document.createElement("link");
  font.rel = "stylesheet";
  font.href = "https://fonts.googleapis.com/css2?family=IBM+Plex+Sans:wght@400;500;600;700&display=swap";
  document.head.appendChild(font);

  var css = [
    ".field input[type=email],.field input[type=password]{width:100%;padding:12px 14px;border:1px solid var(--paper-dark);border-radius:8px;font-size:1rem;background:#fff;color:var(--ink)}",
    "html.design-modern{--paper:#f1f3f7;--paper-edge:#e4e8ef;--paper-dark:#d3d9e3;--ink:#11151c;--ink-soft:#5b6575;",
    "--forest:#1a3d5c;--forest-deep:#12293f;--sandstone:#1a3d5c;--sandstone-light:#2f6aa3;--brass:#2a6db0;--brass-light:#6aa3dd;",
    "--ok:#2f7d4f;--alert:#c03a2b;--shadow:rgba(20,35,60,.14);",
    "--font-display:'IBM Plex Sans',system-ui,sans-serif;--font-body:'IBM Plex Sans',system-ui,sans-serif;--font-mono:'IBM Plex Sans',system-ui,sans-serif}",
    "html.design-modern body{background:#f1f3f7;background-image:none;font-variant-numeric:tabular-nums}",
    "html.design-modern h1,html.design-modern h2{font-weight:700;letter-spacing:-.01em}",
    "html.design-modern .btn{border-radius:12px}",
    "html.design-modern .btn-brass{background:var(--forest);color:#fff;box-shadow:0 1px 2px rgba(20,35,60,.25)}",
    "html.design-modern .btn-brass:hover{filter:brightness(1.12)}",
    "html.design-modern .btn-ghost{background:#fff;color:var(--forest);border:1px solid var(--paper-dark)}",
    "html.design-modern .btn-danger{box-shadow:none;color:#fff}",
    "html.design-modern .link-btn,html.design-modern .anleitung-link a{color:var(--forest)}",
    "html.design-modern .setup-card,html.design-modern .panel{background:#fff;border:1px solid #e3e7ee;border-radius:18px;box-shadow:0 10px 30px rgba(20,35,60,.08)}",
    "html.design-modern .setup-logo{border-color:var(--forest)}",
    "html.design-modern .setup-card h1{color:var(--ink)}",
    "html.design-modern .setup-sub,html.design-modern .brand-sub{color:var(--forest);font-weight:600}",
    "html.design-modern .topbar{background:#fff;color:var(--ink);border-bottom:1px solid #e3e7ee}",
    "html.design-modern .brand h1{color:var(--ink)}",
    "html.design-modern .brand-emblem{border-color:var(--forest)}",
    "html.design-modern .meta-label{color:var(--ink-soft)}",
    "html.design-modern .topbar .link-btn{color:var(--forest);border-bottom:1px dashed var(--forest)}",
    "html.design-modern .conn-connecting{background:#e4e8ef;color:var(--ink-soft)}",
    "html.design-modern .conn-online{background:#dcf1e4;color:#1f5a33}",
    "html.design-modern .conn-offline{background:#fbe1dd;color:#8a1a12}",
    "html.design-modern .view-toggle{background:#e4e8ef}",
    "html.design-modern .view-toggle-option{color:var(--ink-soft)}",
    "html.design-modern .view-toggle[aria-pressed=false] .view-toggle-option[data-mode=ausfuehrlich],html.design-modern .view-toggle[aria-pressed=true] .view-toggle-option[data-mode=kompakt]{background:var(--forest);color:#fff}",
    "html.design-modern .tabbar{background:#fff;border-bottom:1px solid #e3e7ee}",
    "html.design-modern .tab-btn{border-radius:10px 10px 0 0}",
    "html.design-modern .tab-btn.active{background:#eaf0f7;color:var(--forest);border-bottom-color:var(--forest)}",
    "html.design-modern .toggle-btn{border-radius:10px;background:#fff}",
    "html.design-modern .toggle-btn.active{background:var(--forest);border-color:var(--forest);color:#fff}",
    "html.design-modern .chip{border-radius:999px}",
    "html.design-modern .chip.active{background:var(--forest);border-color:var(--forest);color:#fff}",
    "html.design-modern input,html.design-modern select,html.design-modern textarea{border-radius:10px}",
    "html.design-modern .field input:focus{outline-color:var(--brass)}",
    "html.design-modern .dp-kal-zelle{border-color:#e3e7ee;border-radius:10px}",
    "html.design-modern .dp-kal-gewaehlt{outline-color:var(--forest)}",
    "html.design-modern .dp-kal-heute{box-shadow:inset 0 0 0 2px var(--brass)}",
    "html.design-modern .dp-kal-text{color:var(--forest)}",
    "html.design-modern .app-link-card{background:#fff;border-color:var(--paper-dark)}",
    "html.design-modern .install-card{border-color:var(--paper-dark)}",
    "#designToggle{position:fixed;right:16px;bottom:calc(16px + env(safe-area-inset-bottom));z-index:40;background:#1c1f26;color:#fff;border:none;border-radius:999px;padding:12px 18px;font:600 .9rem system-ui,sans-serif;box-shadow:0 6px 18px rgba(0,0,0,.3);cursor:pointer}",
    "body:has(#mobilePayBar:not(.hidden)) #designToggle{bottom:calc(86px + env(safe-area-inset-bottom))}",
    "body:has(#tutBox:not(.hidden)) #designToggle{display:none}",
    "@media print{#designToggle{display:none}}"
  ].join("\n");
  var st = document.createElement("style");
  st.id = "designStyle"; st.textContent = css;
  document.head.appendChild(st);

  function knopf() {
    var b = document.createElement("button");
    b.type = "button"; b.id = "designToggle";
    b.addEventListener("click", function () {
      var neu = wahl === "modern" ? "klassisch" : "modern";
      try { localStorage.setItem(KEY, neu); } catch (e) { /* ignorieren */ }
      anwenden(neu);
    });
    document.body.appendChild(b);
    anwenden(wahl);
  }
  if (document.body) knopf(); else document.addEventListener("DOMContentLoaded", knopf);
})();
