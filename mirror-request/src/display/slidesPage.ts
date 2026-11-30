/**
 * The slides-only room screen (D9-01, SC-1): `/display-screen?view=slides`.
 * The photo surface alone, with no queue column and no queue metadata of any
 * kind. Every TV still renders the same active event and the same snapshot as
 * the default screen (D-12 is untouched) — this file draws fewer REGIONS of
 * it, nothing more.
 *
 * THE DESIGN IS web-slide's SLIDESHOW STAGE, on purpose. The operator walked
 * this view through three passes at the 09-02 human gate (2026-08-13): the
 * first full-bleed cut was "too big", the bounded card that replaced it was
 * still not it, and the third answer named the reference exactly — "ở phase
 * trước (tách extension và webhook còn chạy riêng) thì UI slide đó đẹp hơn".
 * That is the retired web-slide app, whose source D-08 kept in git AS LAYOUT
 * REFERENCE for precisely this moment. What made it read well, ported here:
 * photos on a pure black stage, a 0.6s opacity CROSS-FADE between slides
 * (the first two passes swapped innerHTML instantly, which is most of why
 * they felt cheap), the guest's name small and bold over a bottom gradient
 * rather than at display size, an accent "MỚI"-style pill for the fresh
 * capture, and the white dot rail floating over the photo.
 *
 * What is deliberately NOT ported from web-slide: phone/email/note in the
 * overlay (PII on a wall — the snapshot's photos[] carries {photoUrl, name}
 * only, and that stays the whole wire contract), the header/sidebar chrome,
 * the clear-all button, and its innerHTML interpolation of guest data (every
 * guest-controlled string here goes through textContent / the src property,
 * T-08-10/T-09-03).
 *
 * This is a STANDALONE template-string module, deliberately NOT a refactor of
 * displayPage.ts into shared partials — the cheapest way to keep D9-02 (the
 * bare route renders exactly what it rendered before this phase) trivially
 * true is to not restructure the live page. The cross-page invariants the two
 * files must agree on (fonts, applier allow-list, banner copy, backoff) are
 * pinned by test.
 *
 * ZERO BUILD STEP, ZERO NETWORK AT RENDER TIME — no CDN, no Google Fonts
 * link, no remote stylesheet.
 *
 * A note for anyone editing this file: it is one template literal, so a
 * BACKTICK anywhere inside it — including inside a comment — terminates the
 * string and breaks the build. Quote identifiers with 'single quotes' in
 * comments here, not backticks.
 */

/**
 * This screen's own name, the counterpart to displayPage's badge. Both room
 * screens draw the same photos from the same snapshot, so without these an
 * operator setting up two TVs cannot tell which URL each one is on — see
 * displayPage.ts's SCREEN_BADGE_LABEL for the full reasoning and the timing.
 *
 * Kept as separate constants per file rather than shared: a test asserts they
 * DIFFER, and a shared module would make that assertion about itself.
 */
export const SLIDES_BADGE_LABEL = 'Màn trình chiếu';
export const SLIDES_BADGE_HINT = 'Chỉ ảnh, không hàng chờ';
export const SLIDES_BADGE_PROMINENT_MS = 8000;
/** Past this the photo is smaller than the loss it is compensating for. */
export const SAFE_INSET_MAX_PERCENT = 10;

/**
 * `?safe=` → a bounded integer percent. Exported so the route and its tests
 * read the SAME rule: the test harness reproduces app.ts's handler chain by
 * hand, and a second copy of this parse there would be a copy that can drift.
 *
 * Same discipline as the `view` param it sits beside: a `typeof` guard, so a
 * repeated `?safe=` (which Express hands over as an array) is dropped rather
 * than coerced; a digits-only pattern, so no sign, decimal point, unit or
 * brace is ever considered; and a clamp. Anything else is 0 — the knob off,
 * never an error page.
 */
export function safeInsetFromQuery(raw: unknown): number {
  if (typeof raw !== 'string' || !/^\d{1,2}$/.test(raw)) return 0;
  return Math.min(SAFE_INSET_MAX_PERCENT, Number(raw));
}

/**
 * A projector or TV running with overscan enlarges the HDMI signal past its
 * own visible area and clips the border — the browser is never told, and the
 * page has no way to detect it. A 3:2 photo on a 16:9 stage is fitted by
 * HEIGHT, so it touches the top and bottom edges exactly; overscan therefore
 * eats the composed frame's own border first, which is the part a photo-booth
 * template can least afford to lose.
 *
 * The real fix is on the display ("Just Scan" / "Dot by Dot"). This is the
 * fallback for a rented projector whose menu is locked: it insets the whole
 * stage layer by a percentage so the clipped band falls on black instead of
 * on the photograph. It costs size on a correctly-configured screen, which is
 * exactly why it DEFAULTS TO ZERO and is set per screen at the URL rather
 * than per event in the CMS — overscan is a property of the panel in the
 * room, not of the party being photographed.
 *
 * `safeInsetPercent` is an already-clamped integer (app.ts). It is emitted
 * into a CSS length, so it is re-clamped here and coerced through Math.round
 * rather than trusted: a caller that ever forwards raw query text must not be
 * able to close the declaration.
 */
export function renderSlidesPage(safeInsetPercent = 0): string {
  const safe = Math.min(SAFE_INSET_MAX_PERCENT, Math.max(0, Math.round(Number(safeInsetPercent) || 0)));
  return `<!doctype html>
<html lang="vi">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width,initial-scale=1">
  <title>Photo Booth Slides</title>
  <style>
    /* The same two self-hosted families as the default screen, same reasons
       (T-08-SC): no font CDN, weights 400/700 only, full-coverage builds so a
       diacritic never falls back to a different face mid-name. */
    @font-face{font-family:"Be Vietnam Pro";font-style:normal;font-weight:400;font-display:swap;
      src:url("/assets/fonts/be-vietnam-pro-400.woff2") format("woff2")}
    @font-face{font-family:"Be Vietnam Pro";font-style:normal;font-weight:700;font-display:swap;
      src:url("/assets/fonts/be-vietnam-pro-700.woff2") format("woff2")}
    @font-face{font-family:"Lora";font-style:normal;font-weight:400;font-display:swap;
      src:url("/assets/fonts/lora-400.woff2") format("woff2")}
    @font-face{font-family:"Lora";font-style:normal;font-weight:700;font-display:swap;
      src:url("/assets/fonts/lora-700.woff2") format("woff2")}

    /* Same --event-* allow-list and shipped defaults as the default screen
       (CMS-01, UI-01): correct on first paint, before any WS snapshot. The
       defaults are web-slide's own palette — Phase 8 adopted it wholesale,
       which is why an unconfigured event already looks like the reference. */
    :root{
      --event-bg:#0a0a0f;--event-surface:#13131a;--event-accent:#6c8fff;
      --event-text:#f5f5f7;--event-text-muted:#9a9aa8;
      --event-font:system-ui,-apple-system,"Segoe UI",sans-serif;
      --ink:var(--event-text);--paper:var(--event-bg);--accent:var(--event-accent);
      --surface:var(--event-surface);--muted:var(--event-text-muted);
      --line:rgba(245,245,247,.16);
      --t-caption:clamp(.7rem,.9vw,.95rem);
      --t-label:clamp(1rem,1.5vw,1.4rem);
      --t-display:clamp(2.25rem,6vw,6rem)
    }
    *{box-sizing:border-box}html,body{margin:0;height:100%;overflow:hidden}
    body{background:var(--paper);color:var(--ink);font-family:var(--event-font);font-weight:400;line-height:1.4}

    /* web-slide's stage: pure black, edge to edge. Black is FIXED, not
       var(--event-bg) — a photo wall reads best on black regardless of the
       event's branding, and the reference hard-coded exactly this. The
       event's theme still owns the idle copy colours and the badge accent. */
    .stage{position:fixed;inset:0;overflow:hidden;background:#000;--stage-safe:${safe}%}

    /* The cross-fade. Slides are stacked absolute layers; showing one is an
       opacity transition, never an innerHTML swap — this is the single
       biggest piece of what made the reference feel finished. */
    .slide{position:absolute;inset:var(--stage-safe,0px);display:flex;align-items:center;justify-content:center;
      opacity:0;transition:opacity .6s ease;pointer-events:none}
    .slide.active{opacity:1}
    /* The frame always fills the stage layer and always clips. The photograph
       is fitted INSIDE it by object-fit, so it can never exceed these bounds
       whatever its aspect ratio — see .photo-content below for why that is
       stated as a rule rather than left to the box model. */
    .photo-frame{position:relative;width:100%;height:100%;overflow:hidden}
    .photo-frame .photo-foreground{position:absolute;inset:0;width:100%;height:100%;object-fit:contain;z-index:1}
    .photo-frame.fit-cover .photo-foreground{object-fit:cover}
    /* The caption anchor: the rectangle the photograph ACTUALLY occupies once
       object-fit has letterboxed it, so the nine caption positions and the
       percentage insets below follow the photograph rather than the black.
       left/top/width/height are written by measureFrame() in px.
       This box is deliberately NOT in the photograph's sizing chain any more.
       It used to wrap the <img>, and because its own height was auto, the
       image's max-height:100% resolved against an indefinite height — which
       CSS treats as 'none'. The photograph then rendered at natural size,
       constrained only horizontally, and the frame's overflow:hidden cropped
       the top and bottom off a composed photo-booth template. Sizing the
       image against the frame and MEASURING the result cannot fail that way.
       Until the first measurement it covers the frame, so a caption is never
       parked at 0×0 in the corner. */
    .photo-content{position:absolute;left:0;top:0;width:100%;height:100%;z-index:2;pointer-events:none}
    /* D999.1-06: preserve a composed frame, with its own softened copy only
       filling the otherwise-black stage. The source URL is never CSS; the
       decorative layer receives it through its img.src property in shotTile. */
    .photo-frame .photo-blur{position:absolute;inset:-6%;width:112%;height:112%;object-fit:cover;
      max-width:none;max-height:none;filter:blur(24px);transform:scale(1.04);opacity:.94}

    /* web-slide's bottom overlay: name small and bold over a gradient, fixed
       white on fixed black-fade — legibility over an arbitrary photo cannot
       depend on the event's own theme choices. */
    .slide-overlay{position:absolute;z-index:2;display:flex;max-width:calc(100% - 2rem);
      /* D999.2-20: percentages on padding and the inset properties below
         resolve against the CONTAINING BLOCK, which is .photo-content — the
         box that shrinks to the visible photo. So these are frame-relative
         for free, with no containment and no measurement. Fixed rem values
         ate most of a small frame on a phone. */
      padding:clamp(.3rem,1.6%,.8rem) clamp(.4rem,2%,1rem);
      background:linear-gradient(to top,rgba(0,0,0,.72),transparent);pointer-events:none}
    .caption-top-left{top:clamp(.35rem,2%,1rem);left:clamp(.35rem,2%,1rem);justify-content:flex-start;text-align:left}
    .caption-top-center{top:clamp(.35rem,2%,1rem);left:50%;transform:translateX(-50%);justify-content:center;text-align:center}
    .caption-top-right{top:clamp(.35rem,2%,1rem);right:clamp(.35rem,2%,1rem);justify-content:flex-end;text-align:right}
    .caption-middle-left{top:50%;left:clamp(.35rem,2%,1rem);transform:translateY(-50%);justify-content:flex-start;text-align:left}
    .caption-middle-center{top:50%;left:50%;transform:translate(-50%,-50%);justify-content:center;text-align:center}
    .caption-middle-right{top:50%;right:clamp(.35rem,2%,1rem);transform:translateY(-50%);justify-content:flex-end;text-align:right}
    .caption-bottom-left{bottom:clamp(.35rem,2%,1rem);left:clamp(.35rem,2%,1rem);justify-content:flex-start;text-align:left}
    .caption-bottom-center{bottom:clamp(.35rem,2%,1rem);left:50%;transform:translateX(-50%);justify-content:center;text-align:center}
    .caption-bottom-right{bottom:clamp(.35rem,2%,1rem);right:clamp(.35rem,2%,1rem);justify-content:flex-end;text-align:right}
    /* Cover has no letterbox bar, so its position token selects one of these
       static contrast treatments. No snapshot text or URL enters CSS. */
    .fit-cover .caption-top-left,.fit-cover .caption-top-center,.fit-cover .caption-top-right{background:linear-gradient(to bottom,rgba(0,0,0,.85),transparent)}
    .fit-cover .caption-middle-left,.fit-cover .caption-middle-center,.fit-cover .caption-middle-right{background:rgba(0,0,0,.55)}
    .fit-cover .caption-bottom-left,.fit-cover .caption-bottom-center,.fit-cover .caption-bottom-right{background:linear-gradient(to top,rgba(0,0,0,.85),transparent)}
    /* D999.2-17: the caption is POSITIONED inside the photo box but used to be
       SIZED against the viewport (clamp(1.7rem,2.75vw,3.25rem)). On a TV the
       two boxes nearly coincide, so nobody saw it; on a 390px phone 2.75vw is
       10.7px, the 1.7rem floor won at 27.2px, and a 16:9 photo reduced to a
       thin band carried a caption bigger than it could hold — which the
       two-line clamp below then truncated.

       --photo-w is the measured inline size of .photo-content, published by
       the ResizeObserver in this page's script. Pure CSS cannot do this:
       container queries need container-type:inline-size, which applies
       inline-size containment, and .photo-content is shrink-to-fit around the
       photo — contained, it would collapse to zero width. The var() fallback
       is 100vw, so a browser without ResizeObserver reproduces the old
       viewport behaviour with a floor that no longer dwarfs a phone.

       --cap-scale is the per-item size override (D999.2-08), 1 unless the
       generated per-caption rule sets it. */
    .shotname{--cap-scale:1;
      font-size:calc(clamp(.9rem,var(--photo-w,100vw) * .0275,3.25rem) * var(--cap-scale));
      font-weight:700;letter-spacing:-.02em;
      margin:0;max-width:24ch;overflow-wrap:anywhere;color:#fff;display:-webkit-box;
      -webkit-box-orient:vertical;-webkit-line-clamp:2;overflow:hidden}

    /* The fresh-capture pill, in the event's accent — web-slide's MỚI badge,
       carrying this screen's own copy. */
    .new-badge{position:absolute;top:1rem;left:1rem;background:var(--accent);color:#fff;
      font-size:var(--t-caption);font-weight:700;letter-spacing:.06em;text-transform:uppercase;
      padding:.35rem 1rem;border-radius:2rem;animation:slideIn .4s ease}
    @keyframes slideIn{from{opacity:0;transform:translateY(-8px)}to{opacity:1;transform:none}}

    /* web-slide's dot rail: floating over the photo near the bottom, white
       pill for the active slide. Sits ABOVE the layers so it never fades.

       The rail used to sit at 5.5rem, which put it INSIDE the caption's
       column: the caption box ends 1rem off the bottom (see
       .caption-bottom-*) and a two-line caption at TV size is well over
       5.5rem tall, so the pips landed on top of the words. Both are
       horizontally centred, so no horizontal nudge separates them - the rail
       has to go below the caption's bottom edge. .5rem + the .4rem pip ends
       at .9rem, clearing the 1rem caption floor. */
    #dots{position:absolute;bottom:.5rem;left:50%;transform:translateX(-50%);
      display:flex;gap:.5rem;align-items:center;z-index:3}
    .pip{width:.4rem;height:.4rem;border-radius:50%;background:rgba(255,255,255,.25);transition:all .2s}
    .pip.on{width:1.25rem;border-radius:.2rem;background:#fff}

    /* UI-01: the idle composition, centred on the stage, in the event's own
       colours — the one state where the theme paints the surface itself. */
    .idle-compose{flex-direction:column;text-align:center;gap:.75rem;background:var(--paper)}
    .idle{font-size:var(--t-display);font-weight:700;max-width:13ch;line-height:1.05;margin:0;overflow-wrap:anywhere}
    .label{font-size:var(--t-label);color:var(--muted);margin:0}

    /* Same neutral broken-image fallback and initials avatar as the default
       screen — never the browser's broken-image glyph. The avatar keeps
       web-slide's two-tone gradient. */
    .broken{display:flex;flex-direction:column;align-items:center;justify-content:center;gap:1rem;width:100%;height:100%;color:var(--muted)}
    .broken svg{opacity:.35}
    .broken span{font-size:var(--t-label)}
    .avatar{width:clamp(6rem,10vw,9rem);aspect-ratio:1;border-radius:50%;
      background:linear-gradient(135deg,var(--accent),#a78bfa);color:#fff;
      display:grid;place-items:center;font-size:clamp(2.25rem,4vw,3.5rem);font-weight:700}

    /* D-07: same fixed destructive colour, same reason — a lost feed is an
       operational fault, never a branding surface. */
    #banner{position:fixed;top:0;left:0;right:0;z-index:9;display:none;background:#a33127;color:#fff;
      font-size:var(--t-label);font-weight:700;text-align:center;padding:.9rem 1rem}
    #banner.show{display:block}

    /* CMS-07: the event background sits under the black stage, which keeps
       its own scrim so a photograph is never competing with another
       photograph behind it. Heavier than the waiting screen's scrim for that
       reason. */
    #eventBg{position:fixed;inset:0;z-index:-2;background-size:cover;background-position:center;background-repeat:no-repeat}
    #eventBg:after{content:"";position:absolute;inset:0;background:#000;opacity:var(--event-bg-overlay,.72)}
    /* Top-RIGHT: the screen-identity badge owns the top-left corner. */
    #eventLogo{position:fixed;top:1.6vw;right:1.6vw;z-index:5;max-height:6vh;max-width:16vw;object-fit:contain;pointer-events:none;opacity:.9}

    /* Screen identity. Same shape and timing as the queue screen's badge, and
       deliberately the same corner: an operator comparing two TVs reads the
       same spot on both. Muted rather than accent-tinted here — this stage is
       a black field with photographs on it, and a coloured block on it would
       be the brightest thing in the room. */
    .screenbadge{position:fixed;top:1.6vw;left:1.6vw;z-index:5;pointer-events:none;
      display:flex;flex-direction:column;gap:.2rem;
      background:rgba(255,255,255,.1);color:#fff;
      border:1px solid rgba(255,255,255,.35);border-radius:.6rem;
      padding:1rem 1.5rem;
      transition:opacity .8s ease,transform .8s ease,padding .8s ease;
      transform-origin:top left}
    .screenbadge b{font-size:clamp(1.4rem,2.4vw,2.6rem);font-weight:700;letter-spacing:.04em;text-transform:uppercase;line-height:1}
    .screenbadge span{font-size:clamp(.8rem,1.1vw,1.1rem);color:rgba(255,255,255,.65);letter-spacing:.06em}
    .screenbadge.settled{opacity:.28;transform:scale(.5);padding:.6rem .9rem}

    /* T-09-13: the Agent-offline signal, rendered ONLY on the fault. Fixed
       destructive colour, unreachable from applyEventConfig() below. */
    #agentOffline{position:fixed;bottom:1.5rem;right:1.5rem;z-index:8;
      background:rgba(10,10,15,.72);color:#a33127;font-size:var(--t-caption);
      font-weight:700;letter-spacing:.04em;padding:.5rem 1.1rem;border-radius:2rem}
    #fullscreenToggle{position:fixed;top:1rem;right:1rem;z-index:8;display:inline-flex;align-items:center;gap:.45rem;
      min-height:2.5rem;padding:.45rem .7rem;border:1px solid rgba(255,255,255,.34);border-radius:999px;
      background:rgba(0,0,0,.58);color:#fff;font:700 var(--t-caption)/1 var(--event-font);cursor:pointer;
      box-shadow:0 .3rem 1.25rem rgba(0,0,0,.24);backdrop-filter:blur(10px);transition:background .16s ease,transform .16s ease}
    #fullscreenToggle:hover{background:rgba(0,0,0,.82);transform:translateY(-1px)}
    #fullscreenToggle:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
    #fullscreenToggle[disabled]{display:none}
    #fullscreenToggle svg{width:1rem;height:1rem;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}
  </style>
</head>
<body data-view="slides">
<div id="eventBg" hidden></div>
<img id="eventLogo" alt="" hidden>
<div id="banner" role="status">Mất kết nối — đang thử kết nối lại…</div>
<div class="screenbadge" id="screenbadge" aria-hidden="true"><b>${SLIDES_BADGE_LABEL}</b><span>${SLIDES_BADGE_HINT}</span></div>
<div id="agentOffline" role="status" hidden>● Agent mất kết nối</div>
<div class="stage" id="stage">
  <button id="fullscreenToggle" type="button" aria-label="Bật toàn màn hình" title="Bật toàn màn hình">
    <svg aria-hidden="true" viewBox="0 0 24 24"><path d="M8 3H3v5M16 3h5v5M21 16v5h-5M3 16v5h5"/></svg>
    <span id="fullscreenToggleLabel">Toàn màn hình</span>
  </button>
  <!-- UI-01: server-rendered idle backstop, in the first bytes the browser
       receives — a .slide layer already active, so the first real photo
       cross-fades OVER it instead of appearing after a blank. Shipped-default
       copy; an event's own CTA replaces it on the first snapshot. -->
  <div class="slide active idle-compose" id="hero">
    <p class="idle" id="idleHeading">Sẵn sàng chụp ảnh cùng bạn</p>
    <p class="label" id="idleSub">Quét mã QR bên dưới để đăng ký</p>
  </div>
  <div id="dots"></div>
</div>
<script>
  /* Settles on a timer, not on the first snapshot — a screen that never
     receives one is exactly the screen whose identity is being looked for. */
  setTimeout(function(){
    var badge=document.querySelector('#screenbadge');
    if(badge) badge.classList.add('settled');
  }, ${SLIDES_BADGE_PROMINENT_MS});

  var stage=document.querySelector('#stage'),dots=document.querySelector('#dots'),
      banner=document.querySelector('#banner'),agentOffline=document.querySelector('#agentOffline'),
      hero=document.querySelector('#hero'),fullscreenToggle=document.querySelector('#fullscreenToggle'),
      fullscreenToggleLabel=document.querySelector('#fullscreenToggleLabel');
  var eventCustomCss=document.createElement('style');
  eventCustomCss.id='eventCustomCss';
  document.head.appendChild(eventCustomCss);
  /* D999.2-10: the generated per-caption rules ride the SAME channel the
     operator's event CSS already uses — one string, assigned by textContent.
     Kept in its own element so a config update replaces exactly these rules
     and the operator's own block is not rebuilt underneath them. */
  var captionCss=document.createElement('style');
  captionCss.id='captionCss';
  document.head.appendChild(captionCss);
  /* Where the photograph actually lands inside its frame.

     The <img> now fills the frame and object-fit letterboxes the picture
     inside it, so the picture can never overflow — that part is the browser's
     job and it cannot fail. What the browser does NOT expose is the rectangle
     the picture ends up occupying, and the caption has to sit on that
     rectangle rather than on the black around it. So it is computed here from
     the intrinsic size, which is the same arithmetic object-fit just did.

     This replaces a ResizeObserver that measured the wrapper. Measured in
     Chromium on a 3600x2400 photo in a 1919x1052 frame, that wrapper reported
     1919px - the full frame - because it was a flex item clamped to the frame
     height, not a box hugging the photograph. Every caption was therefore
     sized against the frame, which is exactly what D999.2-17 set out to stop.
     The same measurement showed the image itself rendering 1279px tall in a
     1052px frame and being cropped by overflow:hidden: its max-height:100%
     resolved against the wrapper's auto height, which CSS treats as none. */
  function measureFrame(frame){
    if(!frame)return;
    var img=frame.querySelector('.photo-foreground');
    var content=frame.querySelector('.photo-content');
    if(!img||!content)return;
    var cw=frame.clientWidth,ch=frame.clientHeight;
    var nw=img.naturalWidth,nh=img.naturalHeight;
    var x=0,y=0,w=cw,h=ch;
    /* cover fills the frame by definition, so the frame IS the photo box.
       Anything else is object-fit:contain. With no intrinsic size yet (the
       file has not decoded) the box stays the whole frame, which is the
       pre-measurement default in the stylesheet - never 0x0. */
    if(nw&&nh&&cw&&ch&&frame.className.indexOf('fit-cover')<0){
      var scale=Math.min(cw/nw,ch/nh);
      w=nw*scale;h=nh*scale;x=(cw-w)/2;y=(ch-h)/2;
    }
    content.style.left=x+'px';content.style.top=y+'px';
    content.style.width=w+'px';content.style.height=h+'px';
    content.style.setProperty('--photo-w',Math.round(w)+'px');
  }
  /* Every photo layer on the stage, including the one fading out: a caption
     that jumped size mid-cross-fade would be visible. */
  function remeasure(){
    var frames=stage.querySelectorAll('.photo-frame');
    for(var i=0;i<frames.length;i++)measureFrame(frames[i]);
  }
  /* Guarded: a browser without ResizeObserver still gets the load and resize
     paths below, which is every case that changes the box in practice. */
  var photoSizer=typeof ResizeObserver==='function'?new ResizeObserver(function(entries){
    for(var i=0;i<entries.length;i++)measureFrame(entries[i].target);
  }):null;
  window.addEventListener('resize',remeasure);

  function updateFullscreenToggle(){
    if(!fullscreenToggle||!fullscreenToggleLabel)return;
    var active=Boolean(document.fullscreenElement);
    fullscreenToggleLabel.textContent=active?'Thoát toàn màn hình':'Toàn màn hình';
    fullscreenToggle.setAttribute('aria-label',active?'Thoát toàn màn hình':'Bật toàn màn hình');
    fullscreenToggle.title=active?'Thoát toàn màn hình':'Bật toàn màn hình';
  }
  if(fullscreenToggle){
    if(!document.fullscreenEnabled||!stage){ fullscreenToggle.disabled=true; }
    else {
      fullscreenToggle.addEventListener('click',function(){
        /* Fullscreen only the slide stage. Fullscreening documentElement lets
           browser chrome reflow the page around the stage on some displays,
           which changes the composed photo's apparent proportions. */
        var action=document.fullscreenElement?document.exitFullscreen():stage.requestFullscreen();
        action.catch(function(){ updateFullscreenToggle(); });
      });
      document.addEventListener('fullscreenchange',updateFullscreenToggle);
      document.addEventListener('fullscreenerror',updateFullscreenToggle);
      updateFullscreenToggle();
    }
  }

  // CMS-01: same explicit five-colour-role-plus-font allow-list as the
  // default screen's applier, run on every snapshot rather than once at load
  // (D-12). Not a loop over the snapshot's keys — see displayPage.ts's
  // comment on why that would be a hazard.
  var POSITIONS=['top-left','top-center','top-right','middle-left','middle-center','middle-right','bottom-left','bottom-center','bottom-right'];
  var FONTS={
    'system-ui':'system-ui,-apple-system,"Segoe UI",sans-serif',
    'be-vietnam-pro':'"Be Vietnam Pro",system-ui,-apple-system,sans-serif',
    'lora':'"Lora",Georgia,"Times New Roman",serif'
  };
  /* D999.2-08/D999.2-09/D999.2-10: rebuild the generated per-caption rules.
     Every value written into CSS here is either a trusted local constant (the
     FONTS stack, the class name, the item index) or a number the server has
     already bounded. The operator's declaration list is the only free text,
     and it is emitted only after a second brace check — the validator already
     refuses braces, so one arriving here means a hand-edited row, and the
     cheap answer is to drop the style and keep the caption.

     Nothing is interpolated into HTML: the whole block is assigned by
     textContent, exactly as the operator's own CSS is. */
  function applyCaptions(list){
    var next=[];
    if(Object.prototype.toString.call(list)==='[object Array]'){
      for(var i=0;i<list.length;i++){
        var raw=list[i];
        if(!raw||typeof raw.text!=='string'||!raw.text)continue;
        next.push({
          text:raw.text,
          position:POSITIONS.indexOf(raw.position)>=0?raw.position:captionPosition,
          weight:typeof raw.weight==='number'&&raw.weight>0?raw.weight:1,
          font:FONTS[raw.font]?raw.font:'system-ui',
          size:typeof raw.size==='number'&&raw.size>0?raw.size:100,
          css:typeof raw.css==='string'&&raw.css.indexOf('{')<0&&raw.css.indexOf('}')<0?raw.css:''
        });
      }
    }
    if(!next.length)next=[{text:'{guest_name}',position:captionPosition,weight:1,font:'system-ui',size:100,css:''}];
    captions=next;
    captionWeights=[];
    var running=0,rules='';
    for(var j=0;j<captions.length;j++){
      running+=captions[j].weight;
      captionWeights.push(running);
      var decls='font-family:'+FONTS[captions[j].font]+';';
      if(captions[j].size!==100)decls+='--cap-scale:'+(captions[j].size/100)+';';
      if(captions[j].css)decls+=captions[j].css+';';
      rules+='.shotname.cap-'+j+'{'+decls+'}\\n';
    }
    captionCss.textContent=rules;
  }

  function pickCaption(ordinal){
    if(captions.length===1)return 0;
    /* D999.2-07: weight is a random-mode concept. In sequential the run is
       exactly one pass per caption, in order, so a given photo position always
       shows the same sentence — repeating entries to honour weight would make
       the cycle length depend on the weights. */
    if(captionMode!=='random')return (ordinal||0)%captions.length;
    var total=captionWeights[captionWeights.length-1];
    var roll=Math.random()*total;
    for(var i=0;i<captionWeights.length;i++){if(roll<captionWeights[i])return i;}
    return captions.length-1;
  }

  function applyEventConfig(cfg){
    if(!cfg)return;
    var root=document.documentElement.style;
    // CSS is trusted operator configuration but never template-interpolated:
    // textContent cannot close this element or create script/HTML nodes.
    eventCustomCss.textContent=typeof cfg.customCss==='string'?cfg.customCss:'';
    root.setProperty('--event-bg',cfg.colorDominant);
    root.setProperty('--event-surface',cfg.colorSecondary);
    root.setProperty('--event-accent',cfg.colorAccent);
    root.setProperty('--event-text',cfg.colorText);
    root.setProperty('--event-text-muted',cfg.colorTextMuted);
    root.setProperty('--event-font',FONTS[cfg.fontChoice]||FONTS['system-ui']);
    /* CMS-07: the event background and logo, same contract as the waiting
       screen. NO QR here — this screen is photographs, and a registration
       code over someone's portrait is an advert on a picture frame. The
       waiting screen is where people who have not registered are looking. */
    /* CMS-10: the dim is the operator's number now, not a constant of ours.
       A heavy default kept white type legible over a bright photograph, and
       made a deliberately dark backdrop invisible — which is a judgement about
       the customer's own artwork that this code is in no position to make.
       Clamped here too: the projection clamps, and a page that trusts a number
       it was handed is a page one bad row away from an unreadable wall. */
    var ov=typeof cfg.backgroundOverlay==='number'?cfg.backgroundOverlay:72;
    ov=Math.min(100,Math.max(0,ov));
    document.documentElement.style.setProperty('--event-bg-overlay',String(ov/100));
    var bg=document.querySelector('#eventBg');
    if(bg){
      if(cfg.backgroundUrl){ bg.style.backgroundImage='url("'+encodeURI(cfg.backgroundUrl)+'")'; bg.hidden=false; }
      else { bg.style.backgroundImage=''; bg.hidden=true; }
    }
    var logo=document.querySelector('#eventLogo');
    if(logo){
      if(cfg.logoUrl){ logo.src=cfg.logoUrl; logo.hidden=false; }
      else { logo.removeAttribute('src'); logo.hidden=true; }
    }
  }

  function getInitials(name){
    return String(name||'').trim().split(/\\s+/).map(function(w){return w.charAt(0)}).join('').toUpperCase().slice(0,2);
  }

  /* Builds one stacked .slide layer — web-slide's slide, minus its PII row
     and minus its innerHTML interpolation. Same trust-boundary discipline as
     displayPage.ts: the URL is assigned to the img's src PROPERTY and the
     name to textContent — never interpolated into markup (T-08-10/T-09-03). */
  function shotTile(photo,badgeText,captionOrdinal){
    var slide=document.createElement('div');
    slide.className='slide';
    if(photo&&photo.photoUrl){
      var frame=document.createElement('div');
      frame.className='photo-frame'+(photoFit==='cover'?' fit-cover':photoFit==='contain_blur'?' fit-contain-blur':'');
      if(photoFit==='contain_blur'){
        var blur=document.createElement('img');
        blur.className='photo-blur';
        blur.alt='';
        blur.setAttribute('aria-hidden','true');
        blur.src=photo.photoUrl;
        frame.appendChild(blur);
      }
      var img=document.createElement('img');
      img.className='photo-foreground';
      img.alt='';
      img.addEventListener('error',function(){
        slide.innerHTML='<div class="broken"><svg width="64" height="64" viewBox="0 0 24 24" fill="none" aria-hidden="true">'
          +'<path d="M12 9v5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/>'
          +'<circle cx="12" cy="17.5" r="1.2" fill="currentColor"/>'
          +'<path d="M10.3 3.9 2.4 18a2 2 0 0 0 1.7 3h15.8a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0Z" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/>'
          +'</svg><span></span></div>';
        slide.querySelector('.broken span').textContent='Không tải được ảnh';
      });
      /* The photo box cannot be known until the file has decoded, so the
         measurement is driven by the image's own load event rather than by
         anything on the snapshot path. */
      img.addEventListener('load',function(){measureFrame(frame)});
      img.src=photo.photoUrl;
      frame.appendChild(img);
      var photoContent=document.createElement('div');
      photoContent.className='photo-content';
      frame.appendChild(photoContent);
      if(photoSizer)photoSizer.observe(frame);
      slide.appendChild(frame);
    }else{
      var avatar=document.createElement('div');
      avatar.className='avatar';
      avatar.textContent=getInitials(photo&&photo.name);
      slide.appendChild(avatar);
    }
    // D9-04: guestNameEnabled is read here, not passed in — this is called
    // from both render() (the hero layer) and drawSlide()'s own setInterval
    // callback (the rotation layer), and the module-level flag is what keeps
    // both in step with the latest snapshot. The name rides web-slide's
    // bottom-gradient overlay, small and bold, never at display size.
    if(guestNameEnabled){
      var chosen=pickCaption(captionOrdinal);
      var caption=captions[chosen];
      var overlay=document.createElement('div');
      /* D999.2-05: the item's own position when it set one, otherwise the
         event's — resolved on the server, so this is a straight read. Both
         halves are tokens from POSITIONS, never snapshot text in a selector. */
      overlay.className='slide-overlay caption-'+caption.position;
      var name=document.createElement('p');
      /* The scope key is the item's INDEX, generated locally. It is what ties
         this element to the rule applyCaptions() emitted for it. */
      name.className='shotname cap-'+chosen;
      /* D999.1-02 / D999.2-11, unchanged and deliberately so: substitute into
         a STRING, assign through textContent. This phase touched styling only. */
      name.textContent=caption.text.replace(/\{guest_name\}/g,(photo&&photo.name)||'');
      overlay.appendChild(name);
      (photo&&photo.photoUrl ? photoContent : slide).appendChild(overlay);
    }
    if(badgeText){
      var badge=document.createElement('div');
      badge.className='new-badge';
      badge.textContent=badgeText;
      slide.appendChild(badge);
    }
    return slide;
  }

  /* The cross-fade swap. The new layer is appended invisible, faded in on
     the next frame, and the outgoing layer is removed only after the
     transition has finished — so there is never a black gap between photos,
     which is the property the reference design owes its polish to. */
  var currentLayer=hero,currentKey='idle';
  function showLayer(key,build){
    if(key===currentKey)return;
    currentKey=key;
    var next=build();
    stage.insertBefore(next,dots);
    var previous=currentLayer;
    currentLayer=next;
    requestAnimationFrame(function(){requestAnimationFrame(function(){
      next.classList.add('active');
      if(previous)previous.classList.remove('active');
    })});
    if(previous){setTimeout(function(){if(previous.parentNode)previous.parentNode.removeChild(previous)},700)}
  }

  function drawDots(count,index){
    dots.innerHTML='';
    // Zero-one-many: a single slide draws NO rotation indicator at all.
    if(count<2)return;
    for(var i=0;i<count;i++){
      var pip=document.createElement('span');
      pip.className='pip'+(i===index?' on':'');
      dots.appendChild(pip);
    }
  }

  /* D-10/D-12 slideshow state, re-read from the SNAPSHOT on every update —
     nothing here is captured once at load. Identical to displayPage.ts. */
  var slides=[],slideIndex=0,slideTimer=null,slideKey='',slideDuration=6000;
  // D9-04: the two per-event toggles, re-derived on every render() call from
  // the snapshot's eventConfig (never captured once at load) and read by
  // shotTile()/drawSlide() outside render()'s own call stack.
  var heroTakeoverEnabled=true,guestNameEnabled=true,guestNameTemplate='{guest_name}',captionPosition='bottom-left',photoFit='contain',captionMode='sequential';
  /* D999.2-15: already resolved and already filtered by the server — every
     member is present and no disabled caption is in here. The page selects
     from this list; it never re-derives a fallback. */
  var captions=[{text:'{guest_name}',position:'bottom-left',weight:1,font:'system-ui',size:100,css:''}];
  var captionWeights=[1];
  function stopSlideshow(){ if(slideTimer){clearInterval(slideTimer);slideTimer=null} }
  function syncSlides(data){
    var cfg=data.eventConfig||{};
    var count=typeof cfg.photoCount==='number'?cfg.photoCount:12;
    var duration=typeof cfg.photoDurationMs==='number'&&cfg.photoDurationMs>0?cfg.photoDurationMs:6000;
    var next=(data.photos||[]).filter(function(p){return p&&p.photoUrl}).slice(0,count);
    var key=next.map(function(p){return p.photoUrl}).join('|')+'@'+duration;
    if(key===slideKey)return;
    slideKey=key;slides=next;slideDuration=duration;
    if(slideIndex>=slides.length)slideIndex=0;
    stopSlideshow();
    if(slides.length>1){
      slideTimer=setInterval(function(){
        slideIndex=(slideIndex+1)%slides.length;
        if(currentStageState==='slideshow')drawSlide();
      },slideDuration);
    }
  }
  function drawSlide(){
    var photo=slides[slideIndex];
    showLayer('slide|'+slideIndex+'|'+(photo&&photo.photoUrl),function(){return shotTile(photo,null,slideIndex)});
    drawDots(slides.length,slideIndex);
  }

  var currentStageState='idle';

  function renderIdle(cfg){
    showLayer('idle',function(){
      var layer=document.createElement('div');
      layer.className='slide idle-compose';
      var heading=document.createElement('p');heading.className='idle';
      heading.textContent=cfg.idleHeading||'Sẵn sàng chụp ảnh cùng bạn';
      var sub=document.createElement('p');sub.className='label';
      sub.textContent=cfg.qrCtaText||cfg.idleSub||'Quét mã QR bên dưới để đăng ký';
      layer.appendChild(heading);layer.appendChild(sub);
      return layer;
    });
    drawDots(0,0);
  }

  /* SC-1/D9-03: exactly THREE stage states — just-captured, slideshow, idle.
     This view carries no queue, so there is no announcing branch and no
     capturing branch here; the snapshot's queue-position list and its
     announced-guest name field are never read anywhere in this file. */
  function render(data){
    applyEventConfig(data.eventConfig);
    var cfg=data.eventConfig||{};
    // D9-04: compared against the literal false explicitly, never tested for
    // truthiness — an absent field (a snapshot from a not-yet-restarted
    // server) must mean ON, so today's behaviour holds through a rolling
    // deploy rather than silently losing the hero moment or the guest name.
    heroTakeoverEnabled=cfg.heroEnabled!==false;
    guestNameEnabled=cfg.showGuestName!==false;
    guestNameTemplate=typeof cfg.guestNameTemplate==='string'&&cfg.guestNameTemplate?cfg.guestNameTemplate:'{guest_name}';
    captionPosition=POSITIONS.indexOf(cfg.captionPosition)>=0?cfg.captionPosition:'bottom-left';
    photoFit=['contain','cover','contain_blur'].indexOf(cfg.photoFit)>=0?cfg.photoFit:'contain';
    captionMode=cfg.captionMode==='random'?'random':'sequential';
    applyCaptions(cfg.captionItems);
    // T-09-13: the fault-only Agent signal, re-derived every snapshot.
    agentOffline.hidden=data.agentOnline!==false;
    syncSlides(data);

    // D9-04: heroTakeoverEnabled only gates whether this first branch is
    // taken; with it false the chain falls through to the slideshow branch
    // below, and the just-captured photo is still in data.photos
    // (buildSnapshot() does not read this flag), so it still joins rotation.
    if(heroTakeoverEnabled&&data.justCaptured){
      currentStageState='hero';
      showLayer('hero|'+data.justCaptured.photoUrl,function(){return shotTile(data.justCaptured,'Ảnh vừa chụp')});
      drawDots(0,0);
    }else if(slides.length>=1){
      currentStageState='slideshow';
      drawSlide();
    }else{
      currentStageState='idle';
      renderIdle(cfg);
    }
  }

  /* D-07: identical reconnect discipline to the default screen — a closed
     socket shows a banner and LEAVES THE RENDERED STAGE ALONE, and the retry
     delay GROWS rather than hammering a fixed interval forever. */
  var RETRY_MIN_MS=1000,RETRY_MAX_MS=15000,retryDelay=RETRY_MIN_MS;
  function connect(){
    var protocol=location.protocol==='https:'?'wss':'ws';
    // Multi-event: the screen follows the event named in its own address.
    var ev=new URLSearchParams(location.search).get('event');
    var ws=new WebSocket(protocol+'://'+location.host+'/display'+(ev?'?event='+encodeURIComponent(ev):''));
    ws.onopen=function(){
      retryDelay=RETRY_MIN_MS;
      banner.classList.remove('show');
    };
    ws.onmessage=function(e){
      banner.classList.remove('show');
      render(JSON.parse(e.data).data);
    };
    ws.onclose=function(){
      banner.classList.add('show');
      setTimeout(connect,retryDelay);
      retryDelay=Math.min(Math.round(retryDelay*1.7),RETRY_MAX_MS);
    };
    ws.onerror=function(){ws.close()};
  }
  connect();
</script>
</body></html>`;
}
