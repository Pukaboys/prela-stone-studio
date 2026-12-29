"use client";
/** Cookie Policy. Keep the lists in line with the cookies and browser storage the code uses. */
import { LegalPage } from "@/components/site/legal-page";
import { LEGAL } from "@/lib/legal";
import { pixelEnabled, resetAdsConsent } from "@/lib/meta-pixel";
import { GA_ID, openCookieSettings } from "@/lib/analytics";

export default function Cookies() {
  const pixel = pixelEnabled();
  const ga = Boolean(GA_ID);
  const optional = pixel || ga;
  const which = pixel && ga ? "Google Analytics and the Meta Pixel" : ga ? "Google Analytics" : "the Meta Pixel";
  return (
    <LegalPage title="Cookie Policy">
      <h2>
        1.{" "}
        {optional
          ? `Necessary cookies, and ${pixel ? (ga ? "analytics and advertising" : "advertising") : "analytics"} only if you accept`
          : "Only what the Service needs"}
      </h2>
      {optional && (
        <p>
          The website also uses {which}, but only if you click
          &ldquo;Accept&rdquo; in the cookie notice. Until then, and if you
          choose &ldquo;Necessary only&rdquo;, {pixel && ga ? "they are" : "it is"} not
          loaded and {pixel && ga ? "set" : "sets"} no cookies. {pixel && ga ? "They are" : "It is"} described in section 4, and never used in
          the studio, the Office, customer approval links or the desktop app.
          Everything else below is strictly necessary.
        </p>
      )}
      {!optional && (
        <p>
          Jeo Stone Studio uses only cookies and browser storage that are
          strictly necessary to provide the Service you ask for: keeping you
          signed in, protecting your account, and remembering your settings and
          unsaved work. We do not use analytics, advertising or tracking
          cookies, and we do not share cookie data with advertisers. Because
          these cookies are strictly necessary, the law does not require your
          consent for them; we tell you about them here and in the notice shown
          on the website.
        </p>
      )}
      {optional && (
        <p>
          The cookies and storage in sections 2 and 3 are strictly necessary to
          provide the Service you ask for: keeping you signed in, protecting
          your account, and remembering your settings and unsaved work. The law
          does not require your consent for them.
        </p>
      )}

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
            <td>
              Keeps you signed in to your account and the studio, securely
              (HttpOnly, Secure, signed)
            </td>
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
      <p>
        The studio also keeps some data in your browser&apos;s local storage, on
        your computer only. It is not sent to us unless you save or share it:
      </p>
      <ul>
        <li>
          your studio preferences (snap, grid, default sizes) and your chosen
          language;
        </li>
        <li>
          a draft of unsaved changes, so they can be restored after a crash, and
          the last project you opened;
        </li>
        <li>
          your company details for quotes and customer links, and the assembly
          view settings;
        </li>
        <li>
          whether you have dismissed the cookie notice
          {optional ? ` and your choice about ${which}` : ""}.
        </li>
      </ul>

      <h2>4. Third parties</h2>
      <p>
        Website pages load the &ldquo;Inter&rdquo; font from Google Fonts.
        Google does not set cookies for this, but it receives your IP address
        when your browser loads the font. See our Privacy Policy.
      </p>
      {ga && (
        <>
          <p>
            <b>Google Analytics (only if you accept):</b> loaded from Google
            Ireland Limited to count visitors and see which pages they view and
            how they found the website. Google sets the cookies below and
            receives your IP address and browser details, and may process the
            data in the United States. We do not use it for advertising.
          </p>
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
                <td>_ga, _ga_&lt;ID&gt;</td>
                <td>Google Analytics: tells visits apart with a random identifier</td>
                <td>2 years</td>
              </tr>
            </tbody>
          </table>
        </>
      )}
      {pixel && (
        <>
          <p>
            <b>Meta Pixel (only if you accept):</b> loaded from Meta Platforms
            Ireland Limited to measure which of our Facebook and Instagram ads
            bring visitors and free-trial sign-ups. Meta sets the cookies below
            and receives your IP address and browser details. It is never loaded
            in the desktop app, and it is not loaded at all if you choose
            &ldquo;Necessary only&rdquo;.
          </p>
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
                <td>_fbp</td>
                <td>
                  Meta: recognises this browser across visits to measure ads
                </td>
                <td>90 days</td>
              </tr>
              <tr>
                <td>_fbc</td>
                <td>Meta: remembers the ad you clicked to reach the website</td>
                <td>90 days</td>
              </tr>
            </tbody>
          </table>
        </>
      )}

      <h2>5. Your choices</h2>
      <p>
        You can delete or block cookies and local storage in your browser
        settings. If you block the cookies above, you cannot sign in and the
        studio cannot work properly. Clearing local storage removes unsaved
        drafts and your settings on that computer.
      </p>
      {optional && (
        <p>
          You can withdraw or change your choice about {which} at any time,
          here or with &ldquo;Cookie settings&rdquo; at the bottom of every
          website page. If you withdraw it, we delete {pixel && ga ? "their" : "its"} cookies from this
          website:{" "}
          <button
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={() => {
              if (pixel) resetAdsConsent();
              openCookieSettings();
            }}
          >
            Change my cookie choice
          </button>
        </p>
      )}

      <h2>6. Contact</h2>
      <p>
        Questions: <a href={"mailto:" + LEGAL.email}>{LEGAL.email}</a>.
      </p>
    </LegalPage>
  );
}
