import { redirect } from "next/navigation";

/**
 * "/" is the start page's address on the touchscreen (ops/kiosk_autorun.ps1
 * autoruns it), and the start page is the user's image, built at /start
 * (brief 16 §2.7). Redirected on the server so the screen never paints an
 * intermediate page on boot.
 */
export default function Root() {
  redirect("/start");
}
