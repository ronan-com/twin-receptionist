// Static website generator adapted from Twin AppDeploy v37's generic website.ts
// (version 1796208260239). No live assets or customer information copied.
// The Lottie-style option below uses original inline CSS and vector shapes,
// replacing its asset-dependent animation and photo components without external resources.
export const staticWebsitePresets = [
 { id: "ava", name: "Hey Ava", tagline: "Every call. Every opportunity.", color: "#3758bf", bg: "#f0f3ff", ink: "#17203c", font: "Arial, sans-serif", style: "modern" },
 { id: "remi", name: "Remi", tagline: "Never let a call go unanswered.", color: "#297457", bg: "#ecf5ee", ink: "#172f26", font: "Arial, sans-serif", style: "editorial" },
 { id: "marlow", name: "Marlow AI", tagline: "A better way to answer.", color: "#6b56ae", bg: "#f4f0fc", ink: "#2d2546", font: "Georgia, serif", style: "editorial" },
 { id: "nella", name: "Nella", tagline: "Always there for your customers.", color: "#b75a3e", bg: "#fff4ed", ink: "#34221d", font: "Arial, sans-serif", style: "modern" },
 { id: "calla", name: "Calla", tagline: "Make every conversation count.", color: "#166c78", bg: "#eaf7f8", ink: "#19363a", font: "Arial, sans-serif", style: "modern" },
 { id: "junie", name: "Junie AI", tagline: "Your front desk, reimagined.", color: "#9b5c7c", bg: "#fcf0f5", ink: "#382532", font: "Georgia, serif", style: "editorial" },
 { id: "lottie", name: "Lottie", tagline: "Every call, answered.", color: "#635bff", bg: "#f6f9fc", ink: "#061b31", font: "system-ui, sans-serif", style: "modern" },
] as const;
const brands = staticWebsitePresets;
interface Brand { preset: string; name: string; industry: string; email: string; phone: string; domain: string; }
// The local wrapper deliberately never supplies private installer URLs or email.
const httpsUrl = (value: string) => { try { const url = new URL(value); return url.protocol === "https:" && !url.username && !url.password && !url.search && !url.hash; } catch { return false; } };
const esc = (v: string) =>
  v.replace(
    /[&<>"']/g,
    c =>
      ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[
        c
      ] || c
  );
function legacyWebsiteHtml(brand: Brand, dashboardUrl = '') {
  const p = brands.find(x => x.id === brand.preset) || brands[0];
  const name = esc(brand.name || p.name);
  const field =
    brand.industry === 'All businesses'
      ? 'your business'
      : brand.industry.toLowerCase();
  const subject =
    brand.industry === 'Childcare centres' ? 'centre tours' : 'appointments';
  const email = brand.email
    ? 'mailto:' + esc(brand.email) + '?subject=AI%20receptionist%20demo'
    : '#contact';
  const phone = brand.phone
    ? 'tel:' + brand.phone.replace(/[^0-9+]/g, '')
    : email;
  const contactText = brand.email
    ? esc(brand.email)
    : 'Contact details coming soon';
  const intro =
    brand.industry === 'Childcare centres'
      ? 'Answer family enquiries, book centre tours and give educators more time with children.'
      : 'Answer calls, capture enquiries and book appointments — even when your team is busy.';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name} | AI receptionist</title><meta name="description" content="${name} is an AI receptionist service for ${esc(field)}."><style>
  *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;background:white;color:${p.ink};font-family:Arial,sans-serif;line-height:1.5}a{color:inherit}header{max-width:1160px;margin:auto;padding:22px 5%;display:flex;align-items:center;justify-content:space-between;border-bottom:1px solid #eaeaea;gap:16px}.brand{font-size:24px;font-weight:800;letter-spacing:-1px}.dot{color:${p.color}}.nav{display:flex;align-items:center;gap:24px;font-size:13px}.nav a{text-decoration:none}.button{display:inline-block;background:${p.color};color:white;padding:13px 24px;border-radius:100px;font-weight:700;text-decoration:none;font-size:14px}.hero{max-width:1160px;margin:auto;padding:72px 5%;display:grid;grid-template-columns:${p.style === 'editorial' ? '1.05fr .95fr' : '1fr 1fr'};align-items:center;gap:56px}.eyebrow{font-size:11px;letter-spacing:1.8px;text-transform:uppercase;font-weight:700;color:${p.color}}h1,h2{font-family:${p.font};line-height:1.04;letter-spacing:-.043em;margin:15px 0 20px}h1{font-size:clamp(38px,5.5vw,76px)}h2{font-size:clamp(27px,4vw,47px)}p{color:#626873}.lede{font-size:18px;max-width:500px;margin:0 0 28px}.visual{background:${p.bg};border-radius:32px;padding:34px;min-height:365px;display:grid;align-items:center;position:relative;overflow:hidden}.device{background:white;border-radius:24px;padding:26px;box-shadow:0 20px 50px #00000015;border:1px solid #ffffff;max-width:330px;margin:auto;width:100%;text-align:center}.avatar{width:76px;height:76px;border-radius:50%;display:grid;place-items:center;margin:4px auto 18px;background:${p.color};color:white;font-size:34px;font-weight:800}.status{display:inline-block;background:${p.bg};padding:6px 12px;border-radius:30px;color:${p.color};font-size:12px;font-weight:700}.device h3{margin:14px 0 3px;font-size:24px}.wave{display:flex;gap:5px;justify-content:center;align-items:center;height:52px;margin:14px 0}.wave i{width:5px;border-radius:6px;background:${p.color}}.outcome{background:${p.bg};border-radius:14px;text-align:left;padding:14px;font-size:13px;font-weight:bold}.outcome small{display:block;color:#626873;font-weight:400}.section{max-width:1160px;margin:auto;padding:70px 5%;border-top:1px solid #e7eaed}.cards{display:grid;grid-template-columns:repeat(3,1fr);gap:14px;margin-top:30px}.card{padding:28px;background:${p.bg};border-radius:20px}.card span{font-size:20px;font-weight:bold;color:${p.color}}.card h3{margin:22px 0 0;font-size:21px}.card p{font-size:15px}.contact{background:${p.ink};color:white;text-align:center;padding:75px 5%}.contact p{color:#ddd}.contact h2{margin-bottom:16px}.footer{padding:22px 5%;font-size:13px;display:flex;justify-content:space-between;max-width:1160px;margin:auto}.muted{color:#777} @media(max-width:700px){.nav a:not(.button):not(.login){display:none}.hero{grid-template-columns:1fr;padding:45px 6%;gap:30px}.cards{grid-template-columns:1fr}.visual{min-height:300px;padding:22px}.section{padding:45px 6%}.footer{flex-direction:column;gap:6px}.nav .button{padding:10px 13px}.brand{font-size:21px}}
  /* Each identity has a polished visual language, using its own palette. */
  :root {
    --accent: ${p.color};
    --tint: ${p.bg};
    --ink: ${p.ink};
  }
  body { font-family: -apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif; color:var(--ink); }
  header { padding:26px 6%; border-bottom:1px solid #e8e8eb; }
  .brand { font-size:29px; letter-spacing:-1.7px; font-family:${p.font}; }
  .nav { font-size:14px; font-weight:550; }
  .button {
    padding:14px 22px; border-radius:12px; font-size:14px; font-weight:650;
    box-shadow:0 7px 16px color-mix(in srgb,var(--accent) 15%,transparent);
  }
  .hero { padding:80px 6% 68px; gap:46px; min-height:530px; }
  .eyebrow { font-size:11px; letter-spacing:1.8px; }
  h1 { font-weight:650; font-size:clamp(39px,6.1vw,83px); line-height:.99; letter-spacing:-.065em; }
  h2 { font-weight:650; line-height:1.02; letter-spacing:-.055em; }
  .lede { font-size:18px; line-height:1.65; color:#555960; }
  .hero-links { margin-top:22px; display:flex; align-items:center; gap:12px; flex-wrap:wrap; }
  .hero-text-link { font-size:14px; font-weight:600; text-decoration:none; border-bottom:1px solid var(--accent); padding:3px 0; }
  .visual {
    background:radial-gradient(ellipse at 75% 12%,#ffffff80,transparent 50%),var(--tint);
    min-height:400px; padding:38px; border-radius:28px;
    border:1px solid color-mix(in srgb,var(--accent) 10%,white);
  }
  .visual::before,.visual::after {
    content:''; width:320px; height:320px; position:absolute; border-radius:50%;
    border:1px solid color-mix(in srgb,var(--accent) 19%,transparent);
    left:50%; top:46%; transform:translate(-50%,-50%);
  }
  .visual::after { width:415px; height:415px; }
  .device {
    position:relative; z-index:1; text-align:left; max-width:330px; padding:22px;
    background:#fff; border:1px solid #fff; border-radius:24px; box-shadow:0 26px 65px #15203c1b;
  }
  .device-nav { display:flex; justify-content:space-between; align-items:center; color:#72747c; font-size:10px; letter-spacing:1px; font-weight:650; }
  .device-nav > span:last-child { display:flex; gap:4px; }
  .device-nav i { width:5px;height:5px;background:var(--accent);border-radius:50%; }
  .avatar {
    width:56px;height:56px; margin:19px 0 12px;border-radius:17px;font-size:26px;
    background:linear-gradient(145deg,var(--accent),color-mix(in srgb,var(--accent) 60%,#fff));
    box-shadow:0 9px 18px color-mix(in srgb,var(--accent) 26%,transparent);
  }
  .status { font-size:10px; letter-spacing:.25px; }
  .device h3 { margin:13px 0 4px; font-size:26px; letter-spacing:-1px; line-height:1; }
  .device .muted { font-size:12px; }
  .wave { justify-content:flex-start;height:47px;background:var(--tint);border-radius:10px;padding:8px 12px;gap:5px; }
  .wave i { width:4px;max-height:29px; }
  .outcome { background:white; border-top:1px solid #ececf0; border-radius:0; padding:12px 0 0; color:var(--ink); }
  .outcome small { font-size:11px; }
  .visual-label { position:absolute; z-index:2; bottom:12px; right:17px; color:var(--ink); font-size:10px; font-weight:650; opacity:.7; }
  .feature-strip { max-width:1160px; margin:0 auto; padding:0 6% 48px; display:grid;grid-template-columns:repeat(3,1fr); gap:16px; }
  .feature-strip > div { display:flex; gap:10px; align-items:center; font-size:13px; font-weight:600; padding:13px 0; border-top:1px solid #e9eaed; }
  .feature-strip > div > span { display:grid;place-items:center; width:28px;height:28px;border-radius:8px;background:var(--tint);color:var(--accent); }
  .feature-strip svg { height:16px;width:16px; }
  .section { padding:66px 6%; }
  .section h2 { max-width:670px; }
  .cards { gap:15px; }
  .card { padding:27px; min-height:190px; border:1px solid color-mix(in srgb,var(--accent) 8%,white); border-radius:22px; }
  .card h3 { font-size:22px; line-height:1.1; letter-spacing:-.65px; }
  .card p { font-size:15px;line-height:1.55; }
  .contact { background:var(--ink); padding:78px 6%; }
  .contact h2 { font-size:clamp(36px,5vw,58px); }
  .footer { padding:24px 6%; }
  ${p.style === 'editorial' ? '.hero {grid-template-columns:1.06fr .94fr;} .visual {border-radius:120px 120px 24px 24px;} .button {border-radius:999px;} .card{border-radius:10px;} .brand{font-weight:600;}' : ''}
  ${p.id === 'calla' ? '.visual {background:linear-gradient(145deg,var(--tint),#c5e9e5);border-radius:22px;} .device{transform:rotate(-3deg);}' : ''}
  ${p.id === 'nella' ? '.visual {background:linear-gradient(130deg,#fff0e2,#f1cbba);border-radius:36px 12px 36px 12px;} .button {border-radius:6px;} .card{border-radius:12px;}' : ''}
  ${p.id === 'junie' ? '.visual {border-radius:40% 40% 20px 20px;background:linear-gradient(150deg,#fce8f5,#eac5d7);} .hero{gap:60px;} .device{transform:rotate(3deg);}' : ''}
  ${p.id === 'marlow' ? '.visual {background:linear-gradient(140deg,#eae0f5,#d4c4ea);border-radius:26px;} .hero .eyebrow{letter-spacing:3px;} .card{background:white; border:1px solid #e9e3ee;}' : ''}
  ${p.id === 'remi' ? '.visual {background:linear-gradient(130deg,#e8f3e8,#cbded1);} .card{background:#f5f9f5;} .device{transform:rotate(-4deg);}' : ''}
  @supports not (color:color-mix(in srgb,red,white)) {
    .visual::before,.visual::after { border-color:#ffffffaa; }
    .avatar { background:var(--accent); }
  }
  @media(max-width:700px) {
    header { padding:20px 5%; }
    .brand { font-size:24px; }
    .hero { grid-template-columns:1fr; min-height:auto; padding:45px 6% 30px; gap:30px; }
    h1 { font-size:clamp(43px,12vw,57px); }
    .lede { font-size:16px; }
    .visual { min-height:340px;padding:20px; }
    .device { padding:18px; }
    .nav .button { padding:11px 13px; }
    .feature-strip { grid-template-columns:1fr; gap:0; padding-bottom:25px; }
    .feature-strip>div { padding:12px 0; }
    .section { padding:44px 6%; }
    .cards { grid-template-columns:1fr; }
    .card { min-height:0; }
    .contact { padding:55px 6%; }
  }
</style></head><body>
  <header><a class="brand" style="text-decoration:none" href="#">${name}<span class="dot">.</span></a><nav class="nav"><a href="#how">How it works</a><a href="#features">Features</a>${dashboardUrl && httpsUrl(dashboardUrl) ? '<a class="login" href="'+esc(dashboardUrl)+'">Log in</a>' : ''}<a class="button" href="${email}">Request a demo</a></nav></header>
  <main><section class="hero"><div><div class="eyebrow">AI receptionist for ${esc(field)}</div><h1>${esc(p.tagline)}</h1><p class="lede">${esc(intro)} ${name} is your AI receptionist, built to work around your business.</p><div class="hero-links"><a class="button" href="${email}">Book a demo</a><a class="hero-text-link" href="#how">See how it works</a></div></div><div class="visual"><div class="device"><div class="device-nav"><span>RECEPTIONIST / PREVIEW</span><span><i></i><i></i><i></i></span></div><div class="avatar">${name[0] || 'A'}</div><span class="status">Receptionist concept</span><h3>${name}</h3><div class="muted">Example incoming enquiry</div><div class="wave">${[12, 25, 16, 39, 27, 49, 31, 18, 37, 22, 12].map(h => '<i style="height:' + h + 'px"></i>').join('')}</div><div class="outcome">✓ Example: booking confirmed<small>Illustrative call outcome</small></div></div><span class="visual-label">Illustrative product preview</span></div></section>
  <div class="feature-strip"><div><span>✓</span> Answer customer enquiries</div><div><span>✓</span> Book into your calendar</div><div><span>✓</span> Manage calls in one place</div></div>
  <section class="section" id="features"><div class="eyebrow">Your front desk, simplified</div><h2>More time for the work that matters.</h2><div class="cards"><article class="card"><span>01</span><h3>Answer enquiries</h3><p>A receptionist designed around your business information and call handling needs.</p></article><article class="card"><span>02</span><h3>Book ${esc(subject)}</h3><p>Help callers find a suitable time using your connected calendar.</p></article><article class="card"><span>03</span><h3>Keep your team informed</h3><p>Capture call details, follow-ups and booking outcomes in your connected workspace.</p></article></div></section>
  <section class="section" id="how"><div class="eyebrow">How it works</div><h2>Built around the way you work.</h2><div class="cards"><article class="card"><h3>Tell us about your business</h3><p>Share your hours, services, FAQs and booking requirements.</p></article><article class="card"><h3>Connect your phone and calendar</h3><p>Set up the receptionist and test the experience before going live.</p></article><article class="card"><h3>Stay in control</h3><p>Manage your business information and review activity in your workspace.</p></article></div></section>
  <section class="contact" id="contact"><h2>Meet your new AI receptionist.</h2><p>Let's talk about how ${name} could work for your business.</p><a class="button" href="${email}">Request a demo ↗</a> ${brand.phone ? '<a class="button" style="margin:8px;background:white;color:#111" href="' + phone + '">Call us</a>' : ''}<p>${contactText}</p></section></main><footer class="footer"><strong>${name}</strong><span>AI receptionist and booking services · ${esc(brand.domain || '')}</span></footer></body></html>`;
}

/** Self-contained Lottie-style design. The v37 option relied on canvas scripts
 * and industry photography, so recreate the useful illustrations natively,
 * keeping the preview and downloadable HTML script-free and independent.
 */
function lottieWebsiteHtml(brand: Brand) {
  const name = esc(brand.name || "Lottie");
  const audience = brand.industry === "All businesses" ? "service businesses" : esc(brand.industry.toLowerCase());
  const childcare = brand.industry === "Childcare centres";
  const trades = brand.industry === "Trades and home services";
  const booking = childcare ? "centre tour" : trades ? "service visit" : "appointment";
  const email = brand.email ? "mailto:" + esc(brand.email) + "?subject=AI%20receptionist%20demo" : "#contact";
  const phone = brand.phone ? "tel:" + brand.phone.replace(/[^0-9+]/g, "") : "";
  const faqs = [
    ["Can I keep my current phone number?", "We can discuss compatible call routing and how to connect your existing service."],
    ["How are appointments booked?", "The receptionist follows your configured booking rules and works with supported connected calendars."],
    ["What if the caller needs a person?", "Configure the appropriate escalation or message-taking rules and test them before launch."],
    ["Can I review the calls?", "Review available call notes, captured details and outcomes within your workspace."],
  ];
  const wave = Array.from({ length: 21 }, (_, i) => `<i style="--h:${8 + Math.round(25 * Math.abs(Math.sin(i * 1.37)))}px"></i>`).join("");
  const industryCards = [
    ["01", "Childcare centres", "Answer family enquiries and help organise centre tours."],
    ["02", "Clinics and wellness", "Handle routine questions and appointment requests."],
    ["03", "Trades and local services", "Capture job details and make booking requests easier to manage."],
  ];
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${name} | AI receptionist</title><meta name="description" content="AI reception for ${audience}"><style>
    :root{--ink:#061b31;--muted:#4f647b;--accent:#514bd4;--line:#dde6f0;--pale:#f6f9fc}
    *{box-sizing:border-box}html{scroll-behavior:smooth}body{margin:0;color:var(--ink);background:white;font:16px/1.6 system-ui,sans-serif;overflow-wrap:anywhere}
    a{color:inherit}a:focus-visible,summary:focus-visible{outline:3px solid var(--accent);outline-offset:4px}
    h1,h2,h3,p{margin:0}h1{font-size:clamp(48px,7vw,92px);letter-spacing:-.07em;line-height:1.02;max-width:9ch}h2{font-size:clamp(34px,4.8vw,56px);letter-spacing:-.055em;line-height:1.1}h3{font-size:21px;line-height:1.3}p{color:var(--muted)}
    .container{width:min(1100px,90%);margin:auto}.bar{display:flex;justify-content:space-between;align-items:center;gap:20px;padding:24px 0}.brand{font-size:27px;font-weight:800;letter-spacing:-.06em;text-decoration:none}.brand span{color:var(--accent)}
    nav{display:flex;flex-wrap:wrap;gap:18px;font-size:14px}nav a{text-decoration:none}
    .button{display:inline-flex;align-items:center;justify-content:center;gap:16px;font-weight:700;border-radius:8px;background:var(--accent);color:white;text-decoration:none;padding:13px 19px;font-size:14px}.secondary{background:white;color:var(--accent);border:1px solid var(--line)}
    .lottie-hero{position:relative;isolation:isolate;overflow:hidden;padding:88px 0 76px;background:linear-gradient(160deg,#fff 30%,#f1f1ff 100%)}.lottie-hero:before{content:"";position:absolute;z-index:-1;right:-12%;top:-30%;width:min(760px,90vw);height:760px;border:70px solid #d8d5ff;border-radius:48%;transform:rotate(-28deg);opacity:.6}.hero-grid{display:grid;grid-template-columns:1.05fr .95fr;align-items:center;gap:64px}
    .eyebrow{text-transform:uppercase;font-size:12px;letter-spacing:.14em;color:var(--accent);font-weight:750;margin-bottom:16px}.intro{font-size:20px;max-width:490px;margin:24px 0 28px}.buttons{display:flex;flex-wrap:wrap;gap:12px}
    .panel{background:white;border:1px solid var(--line);border-radius:20px;padding:25px;box-shadow:0 18px 50px #172d5614}.panel-top{display:flex;align-items:center;gap:10px;justify-content:space-between}.chip,.pill{border-radius:999px;background:#eeedff;color:var(--accent);padding:6px 12px;font-size:12px;font-weight:700}.line{padding:12px 0;border-bottom:1px solid var(--line)}.line b{display:block;font-size:12px;color:var(--accent)}.line p{font-size:15px}.wave{height:58px;display:flex;align-items:center;gap:4px;overflow:hidden;justify-content:center}.wave i{height:var(--h);width:5px;background:var(--accent);border-radius:4px}.call-foot{padding:8px 12px;background:var(--pale);font-size:13px;border-radius:8px}
    .section{padding:72px 0;border-bottom:1px solid var(--line)}.pale{background:var(--pale)}.section .lead{margin:18px 0 26px;max-width:62ch}.grid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:16px;margin-top:26px}.tile{background:white;border:1px solid var(--line);padding:24px;border-radius:12px}.tile .number{color:var(--accent);font-weight:800;display:block;margin-bottom:20px}.tile p{margin-top:8px}
    .split{display:grid;grid-template-columns:1fr 1fr;gap:50px;align-items:center}.steps{display:grid;gap:12px}.steps details,.questions details{border:1px solid var(--line);padding:16px;border-radius:12px;background:#fff}.steps details p,.questions details p{margin-top:12px}summary{font-weight:650;cursor:pointer}.questions{display:grid;gap:12px;margin-top:24px}.booking{background:#eeedff;padding:20px;border-radius:10px;margin-top:18px}.booking b{font-size:24px;display:block}
    .orb{position:relative;min-width:0;padding:32px;display:grid;place-items:center;background:white;border:1px solid var(--line);border-radius:20px}.orb svg{width:min(100%,280px);height:auto}.orb .caption{font-size:12px;margin-top:8px}.tools{display:flex;gap:10px;flex-wrap:wrap;margin-top:24px}.tools span{border:1px solid var(--line);border-radius:8px;padding:10px 16px;font-weight:650;background:white}.closing{text-align:center}.closing h2{max-width:20ch;margin:0 auto 18px}.closing .buttons{justify-content:center;margin-top:24px}.footer{padding:32px 0}.footer p{font-size:14px}
    @media(max-width:720px){.bar{align-items:flex-start;flex-direction:column;gap:12px}.hero-grid,.split,.grid{grid-template-columns:1fr;gap:22px}.lottie-hero,.section{padding:44px 0}.lottie-hero:before{height:420px;top:6%;border-width:40px}.panel{padding:18px}.intro{font-size:17px}.tile{padding:20px}.container{width:90%}}
    @media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
  </style></head><body>
  <header class="container bar"><a class="brand" href="#top">${name}<span>∿</span></a><nav aria-label="Main navigation"><a href="#demo">Example call</a><a href="#industries">Industries</a><a href="#faq">FAQ</a><a href="#contact">Contact</a></nav></header>
  <main id="top"><section class="lottie-hero"><div class="container hero-grid"><div><p class="eyebrow">AI receptionist for ${audience}</p><h1>Every call, answered.</h1><p class="intro">${name} helps your team handle enquiries, appointment requests and follow-up details, even when you're busy.</p><div class="buttons"><a class="button" href="#demo">See an example call →</a><a class="button secondary" href="${email}">Request a demo</a></div></div>
  <article class="panel"><div class="panel-top"><strong>Incoming customer call</strong><span class="chip">Illustrative</span></div><div class="line"><b>Caller</b><p>I'd like to arrange a ${booking} next Thursday.</p></div><div class="line"><b>${name}</b><p>Of course. I have 10:30 or 2:15, which suits?</p></div><div class="line"><b>Caller</b><p>Two-fifteen is perfect.</p></div><div class="line"><b>${name}</b><p>Thanks. I've captured your booking details.</p></div><div class="wave" aria-hidden="true">${wave}</div><p class="call-foot">✓ Example booking details captured</p></article></div></section>
  <section class="section pale" id="demo"><div class="container"><p class="eyebrow">Example call · Example outcome</p><h2>From first hello to booked.</h2><p class="lead">Explore a fictional conversation and see how enquiry details can become an appointment request.</p><div class="split"><div class="steps"><details open><summary>1. Customer explains what they need</summary><p>“Could I arrange a ${booking}?”</p></details><details><summary>2. Receptionist checks booking rules</summary><p>“Thursday afternoon is available. Does 2:15 work?”</p></details><details><summary>3. Details are captured</summary><p>“I'll note your name and the requested time.”</p></details></div><article class="panel"><span class="pill">Fictional calendar outcome</span><div class="booking"><strong>Thursday</strong><b>2:15 pm</b><p>Example ${booking}</p></div><p class="lead">Actual booking and confirmation depend on your connected calendar and agreed booking rules.</p></article></div></div></section>
  <section class="section"><div class="container"><p class="eyebrow">Reception, organised</p><h2>Every call, booking and next step.</h2><div class="grid"><article class="tile"><span class="number">01</span><h3>Answer enquiries</h3><p>Use your business's approved information and call rules.</p></article><article class="tile"><span class="number">02</span><h3>Schedule requests</h3><p>Capture appointment details using your connected calendar.</p></article><article class="tile"><span class="number">03</span><h3>Stay informed</h3><p>Review available notes and booking outcomes in your workspace.</p></article></div></div></section>
  <section class="section pale"><div class="container split"><div><p class="eyebrow">Connected workflows</p><h2>A world that keeps calling.</h2><p class="lead">Connect supported services so callers can reach your business and booking details can flow into the tools your team uses.</p><div class="tools"><span>Phone</span><span>Calendar</span><span>Call notes</span></div></div><div class="orb"><svg viewBox="0 0 280 260" fill="none" aria-hidden="true"><g stroke="#635bff" stroke-width="1.5"><circle cx="140" cy="130" r="95" fill="#f6f9fc"/><ellipse cx="140" cy="130" rx="51" ry="95"/><ellipse cx="140" cy="130" rx="95" ry="42"/><path d="M45 130h190M140 35v190M73 62l134 136M207 62 73 198"/><circle cx="140" cy="130" r="116" stroke-dasharray="4 8" opacity=".5"/></g><g fill="#514bd4"><circle cx="140" cy="35" r="5"/><circle cx="207" cy="198" r="5"/><circle cx="45" cy="130" r="5"/></g></svg><p class="caption">Illustration · connected reception workflow</p></div></div></section>
  <section class="section" id="industries"><div class="container"><p class="eyebrow">Industries</p><h2>AI reception for service businesses.</h2><div class="grid">${industryCards.map(([n,title,copy]) => `<article class="tile"><span class="number">${n}</span><h3>${title}</h3><p>${copy}</p></article>`).join("")}</div></div></section>
  <section class="section" id="faq"><div class="container"><p class="eyebrow">Questions and answers</p><h2>Frequently asked questions.</h2><div class="questions">${faqs.map(([q,a]) => `<details><summary>${q}</summary><p>${a}</p></details>`).join("")}</div></div></section>
  <section class="section pale closing" id="contact"><div class="container"><h2>See what ${name} could do for your business.</h2><p>Ask about an example receptionist and the right setup for your team.</p><div class="buttons"><a class="button" href="${email}">Request a demo →</a>${phone ? `<a class="button secondary" href="${phone}">Call us</a>` : ""}</div></div></section></main>
  <footer class="container footer"><strong>${name}</strong><p>${brand.email ? esc(brand.email) : "Contact details coming soon"}${brand.domain ? " · " + esc(brand.domain) : ""}</p></footer></body></html>`;
}

// Three separately composed website designs. The same HTML renders in the
// buyer preview and the exported site, with no shared external dependencies.
export function websiteHtml(brand: Brand, dashboardUrl = '') {
  if (brand.preset === "lottie") return lottieWebsiteHtml(brand);
  if (!['ava', 'remi', 'calla'].includes(brand.preset)) {
    return legacyWebsiteHtml(brand, dashboardUrl);
  }
  const preset = brands.find(b => b.id === brand.preset)!;
  const name = esc(brand.name || preset.name);
  const childcare = brand.industry === 'Childcare centres';
  const trades = brand.industry === 'Trades and home services';
  const industry = brand.industry === 'All businesses' ? 'service businesses' : esc(brand.industry.toLowerCase());
  const appointment = childcare ? 'centre tour' : trades ? 'job' : 'appointment';
  const query = childcare ? 'Hi, do you have tours available this week?' : trades ? 'Hi, can someone come out on Thursday?' : 'Hi, could I book an appointment this week?';
  const response = childcare ? 'Of course. We have Thursday at 10:30 or Friday at 2.' : 'Absolutely. I can offer Thursday at 10:30 or Friday at 2.';
  const message = brand.email ? 'mailto:' + esc(brand.email) + '?subject=AI%20receptionist%20demonstration' : '#contact';
  const telephone = brand.phone ? 'tel:' + brand.phone.replace(/[^0-9+]/g,'') : '';
  const login = dashboardUrl && httpsUrl(dashboardUrl) ? '<a class="nav-login" href="' + esc(dashboardUrl) + '">Sign in</a>' : '';
  const contact = brand.email ? '<a href="mailto:' + esc(brand.email) + '">' + esc(brand.email) + '</a>' : '<span>Contact details coming soon</span>';
  const demo = (label = 'Book a demo') => '<a class="cta" href="' + message + '">' + label + '</a>';
  const callLink = telephone ? '<a class="secondary" href="' + telephone + '">Call us</a>' : '';
  const wave = (n = 25) => Array.from({length:n},(_,i)=>'<i style="--h:' + (7 + Math.round(26*(.3+.7*Math.abs(Math.sin(i*1.7)*Math.cos(i*.31))))) + 'px;--d:' + ((i%7)*.095) + 's"></i>').join('');
  const icon = (type: string) => {
    const paths: Record<string,string> = {
      phone:'<path d="M22 16.9v3a2 2 0 0 1-2.2 2 18 18 0 0 1-7.8-2.8 18 18 0 0 1-5.5-5.5 18 18 0 0 1-2.8-7.8A2 2 0 0 1 5.7 3h3a2 2 0 0 1 2 1.7l.5 3a2 2 0 0 1-.6 1.7l-1.1 1.1a14 14 0 0 0 4 4l1.1-1.1a2 2 0 0 1 1.7-.6l3 .5a2 2 0 0 1 1.7 2z"/>',
      calendar:'<rect x="3" y="5" width="18" height="16" rx="3"/><path d="M16 3v4M8 3v4M3 10h18M8 15h2m4 0h2"/>',
      note:'<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8 8h8m-8 4h8m-8 4h5"/>',
      check:'<path d="m5 12 4 4L19 6"/>',
      arrow:'<path d="M5 12h14m-6-6 6 6-6 6"/>',
      spark:'<path d="m12 3 2.8 6.2L21 12l-6.2 2.8L12 21l-2.8-6.2L3 12l6.2-2.8L12 3z"/>'
    };
    return '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">'+(paths[type]||paths.spark)+'</svg>';
  };
  const mark = '<span class="mark">' + esc((brand.name || preset.name).trim().charAt(0).toUpperCase()) + '</span>';
  const benefit = [
    {i:'phone',t:'Answer your callers',d:'Give customers a helpful response, even when your team is occupied or the office is closed.'},
    {i:'calendar',t:childcare?'Book centre tours':trades?'Schedule jobs':'Book appointments',d:'Find a suitable time using your connected calendar and capture the details your team needs.'},
    {i:'note',t:'Know what happened',d:'Review conversation notes, enquiries and booking outcomes from your workspace.'},
  ];
  const faq = '<section class="faq section" id="faq"><div><span class="overline">Common questions</span><h2>A few things to know.</h2></div><div class="questions">'+[
    ['How does the receptionist work?','We configure your receptionist around your business information and call-handling rules. It answers incoming calls, records enquiries and helps with bookings when connected.'],
    ['Can I use my existing phone number?','We can discuss the right call routing for your current phone service and the setup your business needs.'],
    ['Can it book into my calendar?','Yes, when your supported calendar is connected and booking rules are configured.'],
    ['What if a caller needs a person?','Your receptionist can capture the enquiry or route the call according to the rules you set.']
  ].map(([q,a])=>'<details><summary>'+q+'<span>+</span></summary><p>'+a+'</p></details>').join('')+'</div></section>';
  const footer = '<footer class="footer"><div><a class="brand" href="#top">'+name+'<span class="dot">.</span></a><p>AI reception for '+industry+'.</p></div><div><a href="#features">Features</a><a href="#faq">FAQ</a>'+login+'</div><div>'+contact+'</div></footer>';
  const nav = '<header class="nav" id="top"><a href="#top" class="brand">'+name+'<span class="dot">.</span></a><nav><a href="#features">Features</a><a href="#demo">How it works</a><a href="#faq">FAQ</a>'+login+'</nav>'+demo('Get a demo')+'</header>';
  const callCard = '<div class="call-window"><div class="call-header"><span class="call-icon">'+icon('phone')+'</span><div><b>Incoming enquiry</b><small>Sample conversation</small></div><span class="live-dot">● Demo</span></div><div class="wave">'+wave()+'</div><div class="conversation"><div><span>Customer</span><p>'+query+'</p></div><div class="agent"><span>'+name+'</span><p>'+response+'</p></div><div><span>Customer</span><p>Thursday works, thanks.</p></div></div><div class="call-bottom"><span>'+icon('check')+' Details captured</span><span>Example call</span></div></div>';
  const booking = '<div class="booking-card"><div class="booking-top"><span>'+icon('calendar')+'</span><small>THURSDAY</small></div><b>'+appointment.charAt(0).toUpperCase()+appointment.slice(1)+' scheduled</b><strong>10:30 AM</strong><div class="booking-confirm">'+icon('check')+' Example calendar outcome</div></div>';
  const rows = [
    ['JD','Jordan D.','New enquiry','2 min ago'],
    ['AL','Alex L.',(appointment==='appointment' ? 'Requested an appointment' : 'Requested a '+appointment),'18 min ago'],
    ['SK','Sam K.','Follow-up required','1 hr ago']
  ];
  const inbox = '<div class="inbox"><div class="inbox-head"><div><small>YOUR WORKSPACE</small><h3>Customer enquiries</h3></div><span class="status-pill">Example</span></div>'+rows.map((r,i)=>'<div class="inbox-row"><span class="initial initial-'+i+'">'+r[0]+'</span><div><b>'+r[1]+'</b><small>'+r[2]+'</small></div><small>'+r[3]+'</small></div>').join('')+'</div>';
  const common = `
    :root{--ink:#142334;--text:#526173;--accent:#3159cb;--pale:#eff3fb;--line:#e4e9ef}
    *{box-sizing:border-box}
    html{scroll-behavior:smooth}
    body{margin:0;background:#fff;color:var(--ink);font-family:-apple-system,BlinkMacSystemFont,'Segoe UI',Arial,sans-serif;font-size:16px;line-height:1.55}
    h1,h2,h3,p{margin:0}
    h1,h2{font-weight:650;letter-spacing:-.055em;line-height:1.06}
    h1{font-size:clamp(42px,6vw,79px)}
    h2{font-size:clamp(31px,4.2vw,55px)}
    h3{font-size:19px;letter-spacing:-.025em;line-height:1.3}
    p{color:var(--text)}
    a{color:inherit;text-decoration:none}
    button,input{font:inherit}
    svg{width:20px;height:20px;flex-shrink:0}
    .nav{max-width:1220px;margin:0 auto;padding:22px 4%;display:flex;align-items:center;justify-content:space-between;gap:18px}
    .brand{font-size:28px;font-weight:750;letter-spacing:-1.5px;white-space:nowrap;line-height:1.1}
    .dot{color:var(--accent)}
    .nav nav{display:flex;align-items:center;gap:24px;font-size:14px;font-weight:500}
    .nav nav a:hover,.footer a:hover{text-decoration:underline}
    .cta,.secondary{display:inline-flex;align-items:center;justify-content:center;gap:13px;padding:14px 22px;min-height:47px;font-weight:650;font-size:15px;line-height:1.3}
    .cta{background:var(--accent);color:white;border-radius:9px}
    .cta:hover{filter:brightness(.94)}
    .secondary{border:1px solid var(--line);border-radius:9px;background:white;color:var(--ink)}
    .nav>.cta{min-height:40px;padding:10px 15px;font-size:13px}
    .overline{display:block;color:var(--accent);font-size:11px;font-weight:750;letter-spacing:1.7px;text-transform:uppercase;margin-bottom:16px}
    .lede{font-size:clamp(17px,1.8vw,20px);line-height:1.6;max-width:620px;margin-top:20px}
    .buttons{display:flex;align-items:center;gap:10px;flex-wrap:wrap;margin-top:27px}
    .section{max-width:1220px;margin:auto;padding:82px 5%}
    .section p{margin-top:13px}
    .section-header{max-width:700px;margin-bottom:32px}
    .sample-caption{font-size:11px;color:#788493;margin-top:10px;text-align:center}
    .call-window{border:1px solid var(--line);background:white;border-radius:17px;padding:19px;box-shadow:0 13px 35px #14233413;min-width:0;color:#172938}
    .call-header{display:flex;align-items:center;gap:11px;text-align:left}
    .call-header>div{flex:1;min-width:0}
    .call-header b,.inbox-head h3{font-size:15px;line-height:1.25}
    small{display:block;font-size:11px;color:#74808d}
    .call-icon{width:37px;height:37px;display:grid;place-items:center;background:var(--pale);color:var(--accent);border-radius:12px;flex-shrink:0}
    .live-dot{font-size:10px;color:#23865a;white-space:nowrap}
    .wave{display:flex;align-items:center;justify-content:center;gap:4px;height:57px;background:var(--pale);border-radius:11px;margin:17px 0;padding:9px}
    .wave i{width:3px;border-radius:9px;height:var(--h);background:var(--accent);animation:wave 1.8s var(--d) infinite alternate}
    @keyframes wave{from{transform:scaleY(.4)}to{transform:scaleY(1)}}
    .conversation{display:grid;gap:12px;text-align:left}
    .conversation>div{padding:9px 12px;background:#f4f6f8;border-radius:9px}
    .conversation>div.agent{background:var(--pale)}
    .conversation span{font-size:10px;color:#617181;font-weight:650}
    .conversation p{font-size:13px;line-height:1.35;color:var(--ink);margin:3px 0 0}
    .call-bottom{display:flex;justify-content:space-between;gap:7px;border-top:1px solid #e8edf1;padding-top:13px;margin-top:15px;font-size:10px;color:#71818d}
    .call-bottom span:first-child{display:flex;align-items:center;gap:4px;color:#27875e}
    .call-bottom svg{height:13px;width:13px}
    .booking-card{background:white;padding:17px;border:1px solid var(--line);border-radius:15px;box-shadow:0 10px 27px #152b3d11;text-align:left;color:#152b3d}
    .booking-top{display:flex;align-items:center;gap:8px;margin-bottom:13px}
    .booking-top span{color:var(--accent);display:grid;place-items:center;background:var(--pale);border-radius:9px;width:33px;height:33px}
    .booking-card b{display:block;font-size:13px;font-weight:650}
    .booking-card strong{display:block;font-size:24px;letter-spacing:-1px;margin:4px 0}
    .booking-confirm{display:flex;align-items:center;gap:6px;color:#26855b;font-size:11px;margin-top:12px;padding-top:10px;border-top:1px solid var(--line)}
    .booking-confirm svg{width:15px;height:15px}
    .inbox{background:white;border:1px solid var(--line);border-radius:16px;padding:20px;box-shadow:0 15px 38px #14233412;min-width:0;color:#172938}
    .inbox-head{display:flex;align-items:center;justify-content:space-between;gap:7px;padding-bottom:13px;text-align:left}
    .inbox-head small{font-size:9px;letter-spacing:1px;margin-bottom:3px}
    .status-pill{padding:5px 8px;background:var(--pale);color:var(--accent);font-size:10px;border-radius:999px;white-space:nowrap;font-weight:600}
    .inbox-row{display:flex;align-items:center;gap:9px;padding:13px 0;border-top:1px solid #e9edf1;text-align:left}
    .inbox-row div{flex:1;min-width:0}
    .inbox-row b{font-size:13px}
    .inbox-row small{line-height:1.45;font-size:10px}
    .inbox-row>small{white-space:nowrap}
    .initial{display:grid;place-items:center;flex-shrink:0;width:32px;height:32px;border-radius:10px;background:#e8edfc;color:#4e64ad;font-size:10px;font-weight:650}
    .initial-1{background:#e3f2e8;color:#327b54}
    .initial-2{background:#fff0d9;color:#99713b}
    .feature-icon{display:inline-grid;place-items:center;width:43px;height:43px;border-radius:12px;background:var(--pale);color:var(--accent);margin-bottom:20px}
    .faq{display:grid;grid-template-columns:.8fr 1.2fr;gap:50px;border-top:1px solid var(--line)}
    .questions details{border-bottom:1px solid var(--line)}
    .questions details:first-child{border-top:1px solid var(--line)}
    .questions summary{list-style:none;cursor:pointer;display:flex;align-items:center;justify-content:space-between;gap:15px;font-weight:600;padding:17px 0}
    .questions summary::-webkit-details-marker{display:none}.questions summary>span{font-size:21px;color:var(--accent);font-weight:400}
    .questions details p{font-size:15px;padding:0 0 17px;margin:0}
    .contact{padding:72px 5%;text-align:center;background:var(--pale)}
    .contact h2{max-width:670px;margin:auto}
    .contact p{max-width:570px;margin:16px auto 23px}
    .contact .buttons{justify-content:center}
    .footer{max-width:1220px;margin:auto;padding:35px 5%;display:flex;gap:30px;justify-content:space-between;font-size:13px;color:var(--text)}
    .footer>div{display:flex;gap:10px;align-items:flex-start;flex-direction:column}
    .footer .brand{color:var(--ink)}
    .footer p{margin:0}
    @media(max-width:800px){
      .nav{padding:17px 5%;gap:12px}.brand{font-size:25px}.nav nav a:not(.nav-login){display:none}.nav nav{gap:0;margin-left:auto}
      .nav nav .nav-login{font-size:12px;white-space:nowrap}
      .nav>.cta{min-height:36px;padding:9px 11px;font-size:12px}
      .cta,.secondary{font-size:14px;padding:13px 16px}
      .section{padding:56px 6%}.faq{grid-template-columns:1fr;gap:26px}
      .contact{padding:54px 6%}
      .footer{padding:27px 6%; flex-wrap:wrap;gap:22px}
    }
    @media(prefers-reduced-motion:reduce){*{animation:none!important;scroll-behavior:auto!important}}
  `;
  let css: string;
  let body: string;
  if (brand.preset === 'ava') {
    // Centred SaaS landing page with a product-workspace visual as its hero.
    css = `
      :root{--accent:#314ed4;--ink:#151a35;--text:#5b6175;--pale:#eef1ff;--line:#e3e7f0}
      .ava-hero{text-align:center;padding:63px 6% 0;max-width:1150px;margin:auto;position:relative}
      .ava-hero h1{max-width:880px;margin:auto;font-size:clamp(42px,5.6vw,76px)}
      .ava-hero h1 em{color:var(--accent);font-style:normal}
      .ava-hero .lede{margin:22px auto 0;max-width:650px}
      .ava-hero .buttons{justify-content:center}
      .hero-meta{font-size:13px;margin-top:16px;color:#798197}
      .product-board{position:relative;background:radial-gradient(ellipse at 20% 100%,#dfe8ff,transparent 58%),radial-gradient(ellipse at 92% 5%,#e1dbff,transparent 70%),#f2f5fc;border:1px solid #e5e8f1;border-radius:21px;padding:17px 22px 27px;margin:51px auto 0;text-align:left;overflow:hidden}
      .board-tabs{display:flex;gap:20px;padding:5px 8px 15px;align-items:center;color:#687386;font-size:12px;font-weight:600;border-bottom:1px solid #cfd6ec80}
      .board-tabs .active{color:#314ed4}
      .board-tabs .status-pill{margin-left:auto}
      .product-grid{display:grid;grid-template-columns:1fr .78fr;gap:16px;padding:22px 3% 10px;align-items:center}
      .right-stack{display:grid;gap:12px}
      .board-label{font-size:11px;color:#6d7890;text-align:center;margin-top:9px}
      .ava-features{padding-top:75px}
      .ava-features .section-header{text-align:center;margin:0 auto 35px}
      .feature-grid{display:grid;grid-template-columns:repeat(3,1fr);gap:14px}
      .feature-grid article{border:1px solid var(--line);padding:25px;border-radius:16px;background:white}
      .feature-grid article p{font-size:15px;margin-top:8px}
      .ava-how{display:grid;grid-template-columns:1fr 1fr;gap:38px;align-items:center;padding-top:25px}
      .ava-how .how-preview{padding:25px;background:#f4f6fc;border-radius:20px}
      .ava-how li{margin:14px 0;color:var(--text)}
      @media(max-width:800px){.ava-hero{padding:43px 6% 0}.ava-hero h1{font-size:clamp(39px,10vw,58px)}.product-board{margin-top:31px;padding:12px}.product-grid{grid-template-columns:1fr;padding:16px 0 0}.board-tabs{gap:10px;font-size:11px}.feature-grid,.ava-how{grid-template-columns:1fr}.ava-features{padding-top:50px}.ava-how{gap:21px}}
    `;
    body = '<main><section class="ava-hero"><span class="overline">Your AI receptionist · '+industry+'</span><h1>Get back to work.<br><em>We’ll handle the calls.</em></h1><p class="lede">'+name+' answers enquiries, helps arrange '+(childcare?'centre tours':'bookings')+' and captures customer details, so you can focus on the business.</p><div class="buttons">'+demo()+'<a href="#demo" class="secondary">See how it works</a></div><p class="hero-meta">Phone answering · Booking assistance · Customer enquiries</p><div class="product-board" id="demo"><div class="board-tabs"><span class="active">Reception</span><span>Bookings</span><span>Enquiries</span><span class="status-pill">Product example</span></div><div class="product-grid">'+inbox+'<div class="right-stack">'+booking+'<div class="booking-card"><div class="booking-top"><span>'+icon('phone')+'</span><small>CALL ACTIVITY</small></div><b>Customer enquiry captured</b><div class="wave">'+wave(27)+'</div><small>Illustrative workspace view</small></div></div></div></div><p class="sample-caption">Illustrative product view. Actual activity appears when your receptionist is connected.</p></section><section class="section ava-features" id="features"><div class="section-header"><span class="overline">Less admin. More focus.</span><h2>Everything your front desk needs.</h2><p>Give each customer a clear next step.</p></div><div class="feature-grid">'+benefit.map(x=>'<article><span class="feature-icon">'+icon(x.i)+'</span><h3>'+x.t+'</h3><p>'+x.d+'</p></article>').join('')+'</div></section><section class="section ava-how"><div><span class="overline">From first hello to next steps</span><h2>Turn calls into useful outcomes.</h2><p>We learn your business, connect the tools you use and tailor the call flow around your customers.</p><ol><li>Share your services and availability.</li><li>Connect and test your receptionist.</li><li>Review enquiries and bookings in your workspace.</li></ol>'+demo()+'</div><div class="how-preview">'+callCard+'</div></section>'+faq+'<section class="contact" id="contact"><h2>Meet your new receptionist.</h2><p>Let’s talk about how '+name+' can fit into your business.</p><div class="buttons">'+demo()+callLink+'</div><p>'+contact+'</p></section></main>';
  } else if (brand.preset === 'remi') {
    // Editorial, conversation-first: strong asymmetry and a deep green stage.
    css = `
      :root{--accent:#24664b;--pale:#eaf5ed;--ink:#17332a;--text:#54665d;--line:#dce7df}
      body{background:#fcfdfb}
      .remi-hero{padding:35px 5% 65px;max-width:1220px;margin:auto;display:grid;grid-template-columns:.97fr 1.03fr;align-items:center;gap:32px}
      .remi-copy{padding:20px 0}
      .remi-copy h1{font-weight:600;font-size:clamp(46px,6.4vw,86px);letter-spacing:-.065em}
      .remi-copy h1 i{font-family:Georgia,serif;font-weight:400;letter-spacing:-.07em;color:#327555}
      .remi-copy .overline{letter-spacing:2px}
      .remi-copy .cta,.remi-copy .secondary{border-radius:999px}
      .conversation-stage{background:radial-gradient(circle at 13% 5%,#598e71,transparent 50%),linear-gradient(145deg,#214f3d,#153229);padding:36px 29px;border-radius:25px;min-height:475px;display:flex;flex-direction:column;justify-content:center;overflow:hidden;position:relative}
      .conversation-stage:before{content:'';position:absolute;width:425px;height:425px;border:1px solid #ffffff21;border-radius:50%;left:38%;top:-40%}
      .conversation-stage .call-window{position:relative;max-width:345px;transform:rotate(-2deg);margin:0 15% 0 0;z-index:1}
      .conversation-stage .booking-card{position:relative;align-self:flex-end;width:48%;margin:-32px 0 0;transform:rotate(3deg);z-index:2}
      .stage-caption{position:relative;color:#e2ece4;text-align:right;font-size:10px;margin-top:15px}
      .remi-strip{background:#eaf3e9;border-top:1px solid #dae9df;border-bottom:1px solid #dae9df}
      .remi-strip-inner{max-width:1120px;margin:auto;display:flex;justify-content:space-between;gap:12px;padding:20px 5%;font-size:13px;font-weight:600}
      .remi-strip-inner div{display:flex;align-items:center;gap:8px}
      .remi-strip-inner svg{color:#267c50}
      .remi-features{display:grid;grid-template-columns:.8fr 1.2fr;align-items:start;gap:65px}
      .feature-list{border-top:1px solid var(--line)}
      .feature-row{display:grid;grid-template-columns:42px 1fr;gap:14px;padding:24px 0;border-bottom:1px solid var(--line)}
      .feature-row .feature-icon{margin:0}
      .feature-row p{font-size:15px;margin-top:5px}
      .remi-demo{display:grid;grid-template-columns:1fr .9fr;gap:50px;align-items:center;background:#eef4ed;border-radius:24px;max-width:1100px;padding:50px;margin:0 5% 75px}
      .remi-demo .inbox{position:relative;box-shadow:0 18px 38px #1a483312}
      .remi-demo h2{font-size:clamp(30px,4vw,49px)}
      .remi-demo .cta{margin-top:20px}
      .remi-contact{background:#15392a;color:#f7fff8}
      .remi-contact p{color:#d1e1d5}.remi-contact .cta{background:#e5f3e6;color:#214e36}
      @media(min-width:1220px){.remi-demo{margin-left:auto;margin-right:auto}}
      @media(max-width:800px){.remi-hero{grid-template-columns:1fr;padding:31px 6% 40px;gap:23px}.remi-copy{padding:0}.remi-copy h1{font-size:clamp(45px,11.4vw,61px)}.conversation-stage{min-height:0;padding:23px 17px}.conversation-stage .call-window{margin-right:8%;max-width:none}.conversation-stage .booking-card{width:62%;margin-top:12px}.remi-strip-inner{flex-wrap:wrap;gap:13px}.remi-features,.remi-demo{grid-template-columns:1fr;gap:24px}.remi-demo{padding:25px 20px;margin-bottom:48px}}
    `;
    body = '<main><section class="remi-hero" id="demo"><div class="remi-copy"><span class="overline">The thoughtful AI receptionist</span><h1>Every enquiry deserves <i>an answer.</i></h1><p class="lede">'+name+' gives your customers a friendly point of contact, takes care of booking enquiries and lets your team get on with the day.</p><div class="buttons">'+demo()+'<a class="secondary" href="#features">Explore features</a></div></div><div class="conversation-stage">'+callCard+booking+'<div class="stage-caption">Illustrative call and booking sequence</div></div></section><div class="remi-strip"><div class="remi-strip-inner"><div>'+icon('check')+' Tailored to your business</div><div>'+icon('check')+' Helpful after hours</div><div>'+icon('check')+' Easier '+(childcare?'tour enquiries':'bookings')+'</div></div></div><section class="section remi-features" id="features"><div><span class="overline">Make every conversation count</span><h2>A better experience for your customers.</h2><p>Built around '+industry+'. Designed to fit the way you work.</p></div><div class="feature-list">'+benefit.map(x=>'<article class="feature-row"><span class="feature-icon">'+icon(x.i)+'</span><div><h3>'+x.t+'</h3><p>'+x.d+'</p></div></article>').join('')+'</div></section><section class="remi-demo"><div><span class="overline">Keep the details</span><h2>Know who called and what they needed.</h2><p>See enquiry details and booking outcomes in your connected workspace, ready for your team to review.</p>'+demo()+'</div>'+inbox+'</section>'+faq+'<section class="contact remi-contact" id="contact"><h2>Let’s make reception simpler.</h2><p>Talk to us about the right setup for your business.</p><div class="buttons">'+demo()+callLink+'</div><p>'+contact+'</p></section></main>';
  } else {
    // Modern operations view with a split editorial hero and an original dashboard.
    css = `
      :root{--accent:#087d84;--pale:#e6f5f3;--ink:#102f35;--text:#547079;--line:#dce7e9}
      .calla-hero{max-width:1250px;margin:auto;display:grid;grid-template-columns:1fr 1.08fr;gap:34px;padding:44px 5% 72px;align-items:center}
      .calla-copy .overline{display:inline-flex;align-items:center;padding:8px 12px;border-radius:7px;background:#eaf7f6;color:#0a7779;letter-spacing:.7px}
      .calla-copy h1{font-size:clamp(43px,5.6vw,76px);letter-spacing:-.062em}
      .calla-copy h1 span{color:#087d84}
      .calla-copy .lede{font-size:18px}
      .calla-copy .buttons{gap:10px}
      .calla-desk{background:linear-gradient(155deg,#d9f6ef,#e6f7f8 58%,#eff6ff);border-radius:23px;padding:20px;min-width:0}
      .desk-chrome{display:flex;align-items:center;gap:4px;background:#fff;border-radius:14px 14px 0 0;padding:13px 12px;border-bottom:1px solid #ebeff0}
      .desk-chrome i{width:7px;height:7px;background:#d3e4e5;border-radius:50%}
      .desk-chrome small{font-size:10px;margin-left:auto}
      .desk-layout{display:grid;grid-template-columns:95px 1fr;gap:0;background:#fff;border-radius:0 0 14px 14px;overflow:hidden;box-shadow:0 18px 38px #234d4d1c}
      .desk-side{border-right:1px solid #edf0f1;padding:14px 7px;background:#fbfdfd;display:flex;flex-direction:column;gap:11px}
      .desk-side .mark{display:grid;place-items:center;width:26px;height:26px;background:var(--accent);border-radius:7px;color:white;font-size:13px;font-weight:700;margin:0 0 5px 6px}
      .desk-side div{display:flex;align-items:center;gap:5px;color:#6b8288;padding:6px;font-size:9px;border-radius:6px}
      .desk-side div.active{background:var(--pale);color:var(--accent);font-weight:700}
      .desk-side svg{width:13px;height:13px}
      .desk-main{padding:14px 13px;min-width:0}
      .desk-main h3{font-size:18px;margin-bottom:12px}
      .desk-summary{display:grid;grid-template-columns:1fr 1fr;gap:8px;margin-bottom:13px}
      .desk-summary>div{border:1px solid #e6eded;padding:10px;border-radius:9px;background:#fbfdfd}
      .desk-summary small{font-size:9px}
      .desk-summary b{display:block;font-size:13px;margin-top:3px}
      .desk-summary svg{color:var(--accent);width:15px;height:15px;margin-bottom:4px}
      .desk-main .inbox{padding:10px;border-radius:10px;box-shadow:none}
      .desk-main .inbox-head h3{font-size:12px;margin-bottom:0}
      .desk-main .inbox-head small{font-size:8px}
      .desk-main .inbox-row{padding:8px 0;gap:5px}
      .desk-main .inbox-row b{font-size:10px}
      .desk-main .inbox-row small{font-size:8px}
      .desk-main .initial{width:23px;height:23px;font-size:8px;border-radius:7px}
      .desk-main .inbox-row>small{display:none}
      .desk-footer{display:flex;align-items:center;gap:7px;color:#247b68;font-size:10px;font-weight:600;padding:13px 6px 0}
      .desk-footer svg{width:14px;height:14px}
      .calla-feature-section{background:#f4faf9}
      .calla-features{max-width:1220px;margin:auto;padding:68px 5%}
      .calla-features .section-header{max-width:670px}
      .feature-mosaic{display:grid;grid-template-columns:1.35fr .65fr;gap:15px}
      .mosaic-main,.mosaic-small{background:#fff;border:1px solid var(--line);border-radius:18px;padding:22px}
      .mosaic-main p,.mosaic-small p{font-size:15px;margin-top:10px}
      .mosaic-main .call-window{margin-top:22px;max-width:450px;box-shadow:none}
      .mosaic-stack{display:grid;gap:15px}
      .mosaic-small .feature-icon{margin-bottom:14px}
      .mosaic-small .booking-card{margin-top:17px;box-shadow:none}
      .calla-stages{display:grid;grid-template-columns:1fr 1fr;gap:45px;align-items:start}
      .calla-stages ol{list-style:none;margin:0;padding:0;display:grid;gap:17px}
      .calla-stages li{border-bottom:1px solid var(--line);padding:0 0 17px;display:flex;gap:10px;font-weight:550}
      .calla-stages li>span{color:var(--accent);font-size:12px;font-weight:700}
      @media(max-width:800px){.calla-hero{grid-template-columns:1fr;padding:35px 6% 45px;gap:25px}.calla-copy h1{font-size:clamp(40px,10.5vw,60px)}.calla-copy .lede{font-size:17px}.calla-desk{padding:13px}.desk-layout{grid-template-columns:65px 1fr}.desk-side{padding:10px 3px;gap:7px}.desk-side div{font-size:8px;padding:5px 2px;gap:2px}.desk-side svg{width:11px;height:11px}.desk-main{padding:11px 8px}.feature-mosaic,.calla-stages{grid-template-columns:1fr;gap:15px}.calla-features{padding:45px 6%}.mosaic-main,.mosaic-small{padding:19px}}
    `;
    body = '<main><section class="calla-hero"><div class="calla-copy"><span class="overline">AI reception for '+industry+'</span><h1>Every enquiry.<br>Managed <span>in one place.</span></h1><p class="lede">'+name+' helps you answer customer calls, organise '+(childcare?'centre tours':'appointments')+' and stay in control of your front desk.</p><div class="buttons">'+demo()+'<a class="secondary" href="#demo">See the workspace</a></div></div><div class="calla-desk" id="demo"><div class="desk-chrome"><i></i><i></i><i></i><small>'+name+' · Workspace example</small></div><div class="desk-layout"><aside class="desk-side">'+mark+'<div class="active">'+icon('spark')+' Overview</div><div>'+icon('phone')+' Calls</div><div>'+icon('calendar')+' Bookings</div><div>'+icon('note')+' Enquiries</div></aside><div class="desk-main"><h3>Your reception overview</h3><div class="desk-summary"><div>'+icon('phone')+'<small>Latest call</small><b>New enquiry</b></div><div>'+icon('calendar')+'<small>Next booking</small><b>Thu, 10:30</b></div></div>'+inbox+'</div></div><div class="desk-footer">'+icon('check')+' Example workspace · sample information</div></div></section><div class="calla-feature-section" id="features"><section class="calla-features"><div class="section-header"><span class="overline">A front desk that fits your business</span><h2>From incoming call to the next step.</h2><p>Keep customer information and booking activity together, without chasing scattered notes.</p></div><div class="feature-mosaic"><article class="mosaic-main"><span class="feature-icon">'+icon('phone')+'</span><h3>'+benefit[0].t+'</h3><p>'+benefit[0].d+'</p>'+callCard+'</article><div class="mosaic-stack"><article class="mosaic-small"><span class="feature-icon">'+icon('calendar')+'</span><h3>'+benefit[1].t+'</h3><p>'+benefit[1].d+'</p>'+booking+'</article><article class="mosaic-small"><span class="feature-icon">'+icon('note')+'</span><h3>'+benefit[2].t+'</h3><p>'+benefit[2].d+'</p></article></div></div></section></div><section class="section calla-stages"><div><span class="overline">Get started</span><h2>Make it work your way.</h2><p>We help you get the right receptionist configuration for your business.</p></div><ol><li><span>01</span> Tell us about your business, hours and services.</li><li><span>02</span> Connect your phone and booking tools.</li><li><span>03</span> Test your call flow and go live when ready.</li></ol></section>'+faq+'<section class="contact" id="contact"><h2>Ready to take back your time?</h2><p>Talk with '+name+' about a receptionist that fits your business.</p><div class="buttons">'+demo()+callLink+'</div><p>'+contact+'</p></section></main>';
  }
  return '<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>'+name+' | AI receptionist</title><meta name="description" content="'+name+' offers AI receptionist services for '+industry+'."><style>'+common+css+'</style></head><body>'+nav+body+footer+'</body></html>';
}
