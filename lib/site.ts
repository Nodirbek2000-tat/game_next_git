/** the brand: page titles, link previews, structured data (the same name as the domain, the installed app and the bot) */
export const BRAND_NAME = "Move and Play";
/** what it is, in Uzbek: the logo and the footer */
export const SITE_NAME = "Harakat o‘yinlari";
export const SITE_URL = process.env.NEXT_PUBLIC_SITE_URL ?? "http://localhost:3000";
export const BOT_URL = "https://t.me/moveandplay_bot";

/**
 * Codes from Google Search Console and Yandex Webmaster ("HTML tag" / "meta tag" method; only the content="..." value). Not secret:
 * they are printed in the page. Empty = no tag. They must stay here after the check: both services look again from time to time.
 */
// Google is confirmed by the file public/google072154cce5355bb6.html instead: keep it, Google checks it again from time to time
export const GOOGLE_VERIFICATION = "";
export const YANDEX_VERIFICATION = "";

export const SITE_DESCRIPTION =
  "Kamera orqali butun tana bilan boshqariladigan 3D o‘yinlar. Pult ham, joystik ham kerak emas — qo‘l va oyoqlaringiz o‘yinni boshqaradi.";
