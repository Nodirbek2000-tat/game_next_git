// Look of the game's screens: a night watchman's torch and a hot ember, nothing of the site's violet. Everything starts with .aj-.
// Buttons sit where the thumbs are when the phone is held sideways; the safe-area insets keep them off the notch.

export const STAGE_CSS = `
.aj{--ink:#07080c;--bone:#f2ead9;--dim:rgba(242,234,217,.66);--ember:#ff8a2a;--hot:#ff4a22;--cell:#5fe6ff;--plate:rgba(9,10,14,.72);--edge:rgba(242,234,217,.2);
  position:fixed;inset:0;z-index:50;overflow:hidden;background:var(--ink);color:var(--bone);user-select:none;-webkit-user-select:none;-webkit-touch-callout:none;touch-action:none;
  font-family:var(--font-body),system-ui,sans-serif;-webkit-font-smoothing:antialiased;-webkit-tap-highlight-color:transparent}
.aj *{box-sizing:border-box}
:where(.aj button){font:inherit;color:inherit;cursor:pointer;touch-action:none}
.aj :focus-visible{outline:3px solid var(--cell);outline-offset:3px}
.aj-video,.aj-canvas,.aj-veil,.aj-blood,.aj-field{position:absolute;inset:0;width:100%;height:100%;display:block}
.aj-video{object-fit:cover;max-width:none}
.aj-canvas,.aj-veil,.aj-blood{pointer-events:none}
/* The phone is held sideways but the page cannot turn (rotation lock of the iPhone): hud.ts finds that out with the gyroscope, the buttons turn by themselves */
.aj-turn{position:absolute;inset:0}
.aj[data-turn="1"] .aj-turn,.aj[data-turn="3"] .aj-turn{inset:auto;left:50%;top:50%;width:var(--aj-h);height:var(--aj-w)}
.aj[data-turn="1"] .aj-turn{transform:translate(-50%,-50%) rotate(90deg)}
.aj[data-turn="2"] .aj-turn{transform:rotate(180deg)}
.aj[data-turn="3"] .aj-turn{transform:translate(-50%,-50%) rotate(-90deg)}
.aj[data-turn="1"],.aj[data-turn="3"]{--notch:50px}
/* no camera: an empty dark room */
.aj-room{position:absolute;inset:0;background:radial-gradient(90% 70% at 50% 38%,#3a3f4d,#171a22 60%,#0b0c11)}
/* night: the room is dark except for the torch circle around the crosshair (a still gradient costs nothing per frame) */
.aj-veil{background:radial-gradient(circle at 50% 50%,rgba(4,6,14,.18) 0,rgba(4,6,14,.34) 16vmax,rgba(3,4,10,.9) 40vmax,rgba(2,3,8,.96) 60vmax)}
.aj-blood{opacity:0;background:radial-gradient(circle at 50% 50%,transparent 30%,rgba(190,10,0,.55) 78%,rgba(120,0,0,.85));animation:aj-blood .55s ease-out 1 both paused}
@keyframes aj-blood{0%{opacity:0}12%{opacity:1}100%{opacity:0}}

/* ---- HUD */
.aj-hud{position:absolute;inset:0;pointer-events:none;background:linear-gradient(rgba(5,6,10,.6),transparent) 0 0/100% 92px no-repeat;padding:max(12px,env(safe-area-inset-top)) max(16px,var(--notch,0px),env(safe-area-inset-right)) max(12px,env(safe-area-inset-bottom)) max(16px,var(--notch,0px),env(safe-area-inset-left))}
.aj-top{display:flex;align-items:flex-start;justify-content:space-between;gap:12px}
.aj-hp{width:min(210px,30vw);padding-top:4px}
.aj-hp small,.aj-nums small{display:block;font-size:12px;font-weight:600;color:var(--dim);text-shadow:0 1px 3px #000}
.aj-bar{height:10px;margin-top:4px;background:rgba(0,0,0,.55);border:1px solid var(--edge);transform:skewX(-18deg);overflow:hidden}
.aj-bar i{display:block;height:100%;background:var(--bone);transform-origin:0 50%}
.aj-hp[data-low="1"] .aj-bar i{background:var(--hot)}
.aj-nums{display:flex;gap:20px;text-align:right;text-shadow:0 2px 6px #000}
.aj-nums b{display:block;font-family:var(--font-display-face),var(--font-body),sans-serif;font-size:30px;font-weight:800;line-height:1;letter-spacing:-.02em;font-variant-numeric:tabular-nums}
.aj-tools{display:flex;gap:8px;pointer-events:auto}
.aj-tool{width:46px;height:46px;border:1px solid var(--edge);border-radius:12px;background:var(--plate);display:grid;place-items:center;font-size:19px}
.aj-tool:active{transform:scale(.93)}
.aj-tool[aria-pressed="true"]{background:var(--bone);color:var(--ink)}
.aj-tool svg{width:22px;height:22px;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round}

.aj-mid{position:absolute;left:50%;top:50%;width:0;height:0}
.aj-cross{position:absolute;left:-22px;top:-22px;width:44px;height:44px;opacity:.95}
.aj-cross i{position:absolute;background:#fff;box-shadow:0 0 3px #000}
.aj-cross i:nth-child(1),.aj-cross i:nth-child(2){left:21px;width:2px;height:12px}
.aj-cross i:nth-child(1){top:0}.aj-cross i:nth-child(2){bottom:0}
.aj-cross i:nth-child(3),.aj-cross i:nth-child(4){top:21px;height:2px;width:12px}
.aj-cross i:nth-child(3){left:0}.aj-cross i:nth-child(4){right:0}
.aj-cross::after{content:"";position:absolute;inset:20px;border-radius:50%;background:var(--ember)}
.aj-cross[data-hit="body"]{transform:rotate(45deg) scale(.8)}
.aj-cross[data-hit="head"]{transform:rotate(45deg) scale(1.15)}
.aj-cross[data-hit="body"] i{background:var(--ember)}.aj-cross[data-hit="head"] i{background:var(--hot)}
.aj-arrow{position:absolute;left:-17px;top:-13px;width:34px;height:26px;opacity:0;clip-path:polygon(50% 0,100% 100%,50% 72%,0 100%);background:var(--ember)}
/* own small layers: without them every frame paints the whole screen-wide HUD again */
.aj-arrow,.aj-ammo .aj-bar i,.aj-dodge .aj-bar i{will-change:transform}
.aj-arrow[data-on="1"]{opacity:.9}
.aj-arrow[data-hot="2"]{background:var(--hot);opacity:1}
.aj-say{position:absolute;left:50%;top:24%;transform:translateX(-50%);white-space:nowrap;font-family:var(--font-display-face),var(--font-body),sans-serif;font-weight:900;font-size:clamp(34px,8vmin,76px);letter-spacing:-.03em;text-shadow:0 3px 18px #000;opacity:0;transition:opacity .25s}
.aj-say[data-on="1"]{opacity:1}
.aj-pop{position:absolute;left:50%;top:60%;white-space:nowrap;font-weight:800;font-size:22px;color:#ffd9a8;text-shadow:0 2px 8px #000;opacity:0;animation:aj-pop .9s ease-out 1 both paused}
@keyframes aj-pop{0%{opacity:0;transform:translate(-50%,10px)}12%{opacity:1;transform:translate(-50%,0)}65%{opacity:1}100%{opacity:0;transform:translate(-50%,-22px)}}
.aj-count{position:absolute;left:50%;top:50%;transform:translate(-50%,-50%);text-align:center;text-shadow:0 4px 24px #000}
.aj-count b{display:block;font-family:var(--font-display-face),var(--font-body),sans-serif;font-weight:900;font-size:clamp(90px,34vmin,220px);line-height:.9}
.aj-count span{display:inline-block;margin-top:10px;padding:7px 14px;border-radius:12px;background:var(--plate);font-size:18px;font-weight:600;text-shadow:none}

/* ---- the weapon hand: right thumb; the magazine is the ring of the trigger itself */
.aj-hand{position:absolute;right:max(22px,var(--notch,0px),env(safe-area-inset-right));bottom:max(22px,env(safe-area-inset-bottom));display:flex;align-items:flex-end;gap:14px}
.aj-hand button{pointer-events:auto}
.aj-fire{width:104px;height:104px;border-radius:50%;border:3px solid var(--bone);background:radial-gradient(circle at 50% 42%,rgba(255,138,42,.9),rgba(190,52,10,.86));display:grid;place-items:center}
.aj-fire svg{width:44px;height:44px;fill:none;stroke:#fff;stroke-width:3;stroke-linecap:round}
.aj-fire:active{transform:scale(.94);background:var(--hot)}
.aj-ammo{min-width:82px;min-height:64px;border:1px solid var(--edge);border-radius:14px;background:var(--plate);padding:8px 12px;text-align:left}
.aj-ammo b{display:block;font-family:var(--font-display-face),var(--font-body),sans-serif;font-size:26px;font-weight:800;line-height:1;font-variant-numeric:tabular-nums}
.aj-ammo small{font-size:12px;font-weight:600;color:var(--dim)}
.aj-ammo .aj-bar{height:6px;transform:none;margin-top:5px}
.aj-ammo .aj-bar i{background:var(--cell)}
.aj-ammo[data-low="1"]{border-color:var(--hot)}.aj-ammo[data-low="1"] .aj-bar i{background:var(--hot)}
.aj-dodge{position:absolute;left:max(22px,var(--notch,0px),env(safe-area-inset-left));bottom:max(22px,env(safe-area-inset-bottom));pointer-events:auto;height:72px;padding:0 20px;border-radius:16px;border:2px solid var(--edge);background:var(--plate);font-weight:700}
.aj-dodge:active{transform:scale(.95)}
.aj[data-narrow="1"] .aj-dodge{bottom:calc(max(22px,env(safe-area-inset-bottom)) + 96px)}
.aj-dodge .aj-bar{display:block;height:6px;transform:none;margin-top:8px}.aj-dodge .aj-bar i{background:var(--cell)}
.aj-dodge[data-ready="0"] span:first-child{opacity:.5}
.aj-dodge[data-moved="1"]{border-color:var(--cell);background:rgba(95,230,255,.3)}
.aj-debug{position:absolute;left:50%;bottom:6px;transform:translateX(-50%);font:12px/1.3 ui-monospace,monospace;background:rgba(0,0,0,.6);padding:2px 8px;white-space:nowrap}

/* ---- screens */
.aj-screen{position:absolute;inset:0;overflow:auto;touch-action:pan-y;display:flex;padding:max(18px,env(safe-area-inset-top)) max(24px,env(safe-area-inset-right)) max(18px,env(safe-area-inset-bottom)) max(24px,env(safe-area-inset-left))}
.aj-screen.veil{background:rgba(5,6,10,.78)}
.aj-screen button,.aj-screen a{touch-action:manipulation}
.aj-poster{position:absolute;inset:0;overflow:hidden;background:radial-gradient(60% 90% at 74% 46%,#3b2416 0,#15100f 45%,var(--ink) 78%)}
.aj-poster img{position:absolute;right:-5%;bottom:0;height:100%;width:auto;max-width:none}
.aj-poster::after{content:"";position:absolute;inset:0;background:linear-gradient(90deg,var(--ink) 18%,rgba(7,8,12,.72) 46%,transparent 72%)}
.aj-body{position:relative;margin:auto 0;width:min(520px,100%)}
.aj-center{margin:auto;width:min(520px,100%)}
.aj h1,.aj h2{font-family:var(--font-display-face),var(--font-body),sans-serif;font-weight:900;letter-spacing:-.035em;line-height:.95;margin:0;text-wrap:balance}
.aj h1{font-size:clamp(46px,15vmin,92px)}
.aj h2{font-size:clamp(30px,9vmin,52px)}
.aj-lead{margin:12px 0 0;font-size:17px;line-height:1.45;color:var(--bone);max-width:44ch}
.aj-note{margin:12px 0 0;font-size:14px;line-height:1.45;color:var(--dim);max-width:52ch}
.aj-row{display:flex;flex-wrap:wrap;gap:10px;margin-top:18px}
.aj-modes{display:grid;grid-template-columns:1fr 1fr;gap:10px;margin-top:18px}
.aj-mode{min-height:64px;padding:10px 14px;text-align:left;border-radius:14px;border:2px solid var(--edge);background:var(--plate)}
.aj-mode b{display:block;font-size:17px}.aj-mode span{font-size:13px;color:var(--dim);line-height:1.3;display:block}
.aj-mode[aria-pressed="true"]{border-color:var(--ember);background:rgba(255,138,42,.16)}
.aj-btn{display:inline-flex;align-items:center;justify-content:center;min-height:54px;padding:0 24px;border-radius:14px;border:2px solid var(--ember);background:var(--ember);color:#190b02;font-weight:800;font-size:17px;text-decoration:none}
.aj .aj-btn{color:#190b02}
.aj-btn:active{transform:translateY(1px)}
.aj-btn.ghost,.aj .aj-btn.ghost{background:transparent;border-color:var(--edge);color:var(--bone)}
.aj-steps{margin:14px 0 0;padding-left:22px;list-style:decimal;font-size:16px;line-height:1.5}
.aj-steps li::marker{color:var(--ember);font-weight:700}
.aj-stats{display:grid;grid-template-columns:repeat(auto-fit,minmax(104px,1fr));gap:12px 18px;margin:18px 0 0}
.aj-stats div{border-top:2px solid var(--edge);padding-top:8px}
.aj-stats dt{font-size:13px;color:var(--dim)}
.aj-stats dd{margin:2px 0 0;font-family:var(--font-display-face),var(--font-body),sans-serif;font-size:26px;font-weight:800;font-variant-numeric:tabular-nums}
.aj-score{font-family:var(--font-display-face),var(--font-body),sans-serif;font-weight:900;font-size:clamp(56px,20vmin,120px);line-height:.95;letter-spacing:-.04em;font-variant-numeric:tabular-nums}
.aj-spin{width:44px;height:44px;border-radius:50%;border:4px solid var(--edge);border-top-color:var(--ember);animation:aj-spin 1s linear infinite;margin-bottom:16px}
@keyframes aj-spin{to{transform:rotate(1turn)}}
@media (orientation:portrait){.aj-poster::after{background:linear-gradient(0deg,var(--ink) 34%,rgba(7,8,12,.6) 62%,transparent)}.aj-poster img{right:50%;transform:translateX(50%);height:52%;bottom:auto;top:0}.aj-body{margin:auto 0 0}.aj-nums{gap:14px}.aj-nums b{font-size:24px}}
@media (max-height:360px){.aj h1{font-size:40px}.aj-lead{font-size:15px;line-height:1.35;margin-top:8px}.aj-note{font-size:12.5px;line-height:1.35;margin-top:8px}.aj-modes,.aj-row{margin-top:10px}.aj-mode{min-height:52px;padding:6px 12px}.aj-btn{min-height:46px}.aj-fire{width:88px;height:88px}}
/* globals.css cuts every animation to nothing here; these tell the player something, so they stay, without movement */
@media (prefers-reduced-motion:reduce){.aj-spin{animation-duration:3s!important;animation-iteration-count:infinite!important}.aj-blood{animation-duration:.55s!important}.aj-pop{animation-name:aj-fade;animation-duration:.9s!important}@keyframes aj-fade{0%,100%{opacity:0}15%,70%{opacity:1}0%,100%{transform:translate(-50%,0)}}}
`;
