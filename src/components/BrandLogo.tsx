import Link from "next/link";

/** The LBI page of the RACE Innovations site. */
export const BRAND_URL = "https://raceinnovations.in/intellect/lbi";

/** The wide logo with the company name: 831 x 156 pixels. */
export const BRAND_WORDMARK = "/brand/race-innovations-logo.png";
/** The tall "R" mark from the company site's footer: 195 x 320 pixels. */
export const BRAND_MARK = "/brand/race-innovations-mark.png";

const focusRing = "shrink-0 rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-blue-600";

/**
 * The RACE Innovations logo. `mark` shows the tall "R" mark, for narrow places; otherwise the
 * wide logo is shown. The height is set by the caller and the width follows.
 *
 * With `home` it leads to the app's home page (the project list), for the top bars of pages
 * that need a sign-in. Without it, it leads to the company's LBI page.
 */
export function BrandLogo({ className = "h-7", mark = false, home = false }: { className?: string; mark?: boolean; home?: boolean }) {
  const image = (
    // eslint-disable-next-line @next/next/no-img-element -- a small static file that must also load on pages open to people who are not signed in
    <img
      src={mark ? BRAND_MARK : BRAND_WORDMARK}
      alt="RACE Innovations"
      width={mark ? 195 : 831}
      height={mark ? 320 : 156}
      className={`${className} w-auto`}
    />
  );
  if (home) {
    return (
      <Link href="/" title="Home: all projects" aria-label="Home: all projects" className={focusRing}>
        {image}
      </Link>
    );
  }
  return (
    <a href={BRAND_URL} title="RACE Innovations: Location Based Intelligence" className={focusRing}>
      {image}
    </a>
  );
}
