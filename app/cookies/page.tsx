"use client";
/** Cookie Policy. Keep the lists in line with the cookies and browser storage the code uses. */
import { LegalPage } from "@/components/site/legal-page";
import { LEGAL } from "@/lib/legal";

export default function Cookies() {
  return (
    <LegalPage title="Cookie Policy">
      <h2>1. Only what the Service needs</h2>
      <p>
        Jeo Stone Studio uses only cookies and browser storage that are strictly necessary to provide the Service you ask for: keeping you signed in,
        protecting your account, and remembering your settings and unsaved work. We do not use analytics, advertising or tracking cookies, and we do not share
        cookie data with advertisers. Because these cookies are strictly necessary, the law does not require your consent for them; we tell you about them here
        and in the notice shown on the website.
      </p>

      <h2>2. Cookies</h2>
      <table>
        <thead>
          <tr>
            <th>Name</th>
            <th>Purpose</th>
            <th>Duration</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>jeo_account</td>
            <td>Keeps you signed in to your account and the studio, securely (HttpOnly, Secure, signed)</td>
            <td>30 days, or until you sign out</td>
          </tr>
          <tr>
            <td>jeo-lang</td>
            <td>Remembers the language you chose</td>
            <td>1 year</td>
          </tr>
        </tbody>
      </table>

      <h2>3. Storage in your browser</h2>
      <p>The studio also keeps some data in your browser&apos;s local storage, on your computer only. It is not sent to us unless you save or share it:</p>
      <ul>
        <li>your studio preferences (snap, grid, default sizes) and your chosen language;</li>
        <li>a draft of unsaved changes, so they can be restored after a crash, and the last project you opened;</li>
        <li>your company details for quotes and customer links, and the assembly view settings;</li>
        <li>whether you have dismissed the cookie notice.</li>
      </ul>

      <h2>4. Third parties</h2>
      <p>
        Website pages load the &ldquo;Inter&rdquo; font from Google Fonts. Google does not set cookies for this, but it receives your IP address when your
        browser loads the font. See our Privacy Policy.
      </p>

      <h2>5. Your choices</h2>
      <p>
        You can delete or block cookies and local storage in your browser settings. If you block the cookies above, you cannot sign in and the studio cannot
        work properly. Clearing local storage removes unsaved drafts and your settings on that computer.
      </p>

      <h2>6. Contact</h2>
      <p>
        Questions: <a href={"mailto:" + LEGAL.email}>{LEGAL.email}</a>.
      </p>
    </LegalPage>
  );
}
