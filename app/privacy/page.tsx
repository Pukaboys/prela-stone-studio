"use client";
/** Privacy Policy. Business details: lib/legal.ts. Keep it in line with what the code stores. */
import { LegalPage } from "@/components/site/legal-page";
import { LEGAL } from "@/lib/legal";
import { pixelEnabled } from "@/lib/meta-pixel";
import { GA_ID } from "@/lib/analytics";

export default function Privacy() {
  return (
    <LegalPage title="Privacy Policy">
      <h2>1. Who is responsible</h2>
      <p>
        {LEGAL.company}, registration number {LEGAL.registration},{" "}
        {LEGAL.address} (&ldquo;we&rdquo;, &ldquo;us&rdquo;) is the controller
        of the personal data described in this policy. For any question or
        request about your data, write to{" "}
        <a href={"mailto:" + LEGAL.email}>{LEGAL.email}</a>.
      </p>
      <p>
        This policy covers the website {LEGAL.website}, the online studio, the
        Office, the desktop app and customer approval links. Data that our
        customers store about <i>their own</i> customers is processed by us on
        their behalf; for that data our customer is the controller (see section
        8).
      </p>

      <h2>2. What we collect and why</h2>
      <table>
        <thead>
          <tr>
            <th>Data</th>
            <th>Purpose</th>
            <th>Legal basis</th>
          </tr>
        </thead>
        <tbody>
          <tr>
            <td>
              Account: email, name or company, password (stored only as a secure
              hash), plan, licence dates, team members&apos; emails
            </td>
            <td>
              Create and run your account, sign you in, provide the Service
            </td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>Acceptance of the Terms: version and date</td>
            <td>Prove the agreement between us</td>
            <td>Contract; legitimate interest</td>
          </tr>
          <tr>
            <td>
              Payments: plan, amount, date, payment reference, and the payer
              details shown on the bank transfer, or the card payment result and
              reference from POK
            </td>
            <td>Activate your licence, keep accounts, meet tax obligations</td>
            <td>Contract; legal obligation</td>
          </tr>
          <tr>
            <td>
              Signed-in browsers and desktop computers: browser or computer
              name, device identifier, dates of activation and last use
            </td>
            <td>
              Keep you signed in, apply the number of computers in your plan,
              let you sign out other devices
            </td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>
              Activity log: date and time, action (for example sign-in,
              download, licence check), IP address, browser or device type
            </td>
            <td>
              Security, preventing abuse and licence misuse, support, resolving
              disputes
            </td>
            <td>Legitimate interest</td>
          </tr>
          <tr>
            <td>
              Your content: projects, slab photos, prices, quotes, stock,
              company details and logo
            </td>
            <td>Store and process your work as part of the Service</td>
            <td>Contract</td>
          </tr>
          <tr>
            <td>Emails you send us and our replies</td>
            <td>Answer your questions, support, sales</td>
            <td>Contract; legitimate interest</td>
          </tr>
          <tr>
            <td>Server logs: IP address, page requested, time, browser type</td>
            <td>Run the servers securely, detect attacks and faults</td>
            <td>Legitimate interest</td>
          </tr>
          {GA_ID && (
            <tr>
              <td>
                Website analytics, only if you accept them in the cookie notice:
                pages visited, how you arrived, approximate location (country
                and city), device and browser type, and a random identifier
                stored in a cookie (Google Analytics)
              </td>
              <td>Understand how visitors find and use the website, and improve it</td>
              <td>Consent, which you can withdraw at any time</td>
            </tr>
          )}
        </tbody>
      </table>
      <p>
        Where we rely on legitimate interest, our interest is to run a secure,
        reliable and paid service, protect it against misuse and defend our
        legal rights. You must give us the account data marked
        &ldquo;contract&rdquo;; without it we cannot provide the Service.
      </p>

      <h2>3. Customer approval links</h2>
      <p>
        When someone opens a customer approval link they see the project the
        sender chose to share. If they approve or ask for changes, we store the
        name and comment they enter and the time, and pass them to the sender.
        Repeated requests are counted per IP address for a short time to prevent
        abuse.
      </p>

      <h2>4. What we do not do</h2>
      <ul>
        <li>We do not sell personal data.</li>
        {pixelEnabled() || GA_ID ? (
          <li>
            We do not use analytics or advertising trackers, except{" "}
            {[GA_ID && "Google Analytics", pixelEnabled() && "the Meta Pixel"].filter(Boolean).join(" and ")} on
            the website if you accept {pixelEnabled() && GA_ID ? "them" : "it"} in the cookie notice (see section 5).{" "}
            {pixelEnabled() && GA_ID ? "They never run" : "It never runs"} in the studio, the Office, customer approval
            links or the desktop app.
          </li>
        ) : (
          <li>
            We do not use analytics, advertising or social-media trackers.
          </li>
        )}
        <li>
          We do not make decisions about you based solely on automated
          processing that have legal or similarly significant effects.
        </li>
      </ul>

      <h2>5. Who receives your data</h2>
      <ul>
        <li>
          <b>Hosting:</b> our servers are rented from {LEGAL.hosting}, which
          stores the data on our behalf under a data processing agreement. Our
          email is handled on the same servers.
        </li>
        <li>
          <b>Card payments:</b> if you pay by card, the payment is processed by
          POK (pokpay.io), which receives the payment details on its own page.
          We receive only the amount, the result and a reference; we never see
          or store your card number.
        </li>
        <li>
          <b>Fonts:</b> website pages load the &ldquo;Inter&rdquo; font from
          Google Fonts (Google Ireland Limited). Your browser therefore sends
          your IP address to Google when it loads the font.
        </li>
        {GA_ID && (
          <li>
            <b>Website analytics:</b> only if you click &ldquo;Accept&rdquo; in
            the cookie notice, Google Analytics (Google Ireland Limited)
            processes the analytics data described in section 2 on our behalf.
            Google may process it in the United States; Google is certified
            under the EU-U.S. Data Privacy Framework. We do not use Google
            Signals or share the data with Google for advertising.
          </li>
        )}
        {pixelEnabled() && (
          <li>
            <b>Advertising:</b> only if you click &ldquo;Accept&rdquo; in the
            cookie notice, website pages load the Meta Pixel from Meta Platforms
            Ireland Limited. It tells Meta that you visited the website and, if
            you create an account, that a free trial was started, so we can see
            which of our Facebook and Instagram ads work. Meta receives your IP
            address, browser details and its own cookies, and may combine them
            with your Meta account and transfer them to the United States. It
            receives no email address, password or project data from us. Legal
            basis: your consent, which you can withdraw at any time on the
            Cookie Policy page.
          </li>
        )}
        <li>
          <b>People you share with:</b> when you create a customer approval
          link, the people who have the link can see the shared project.
        </li>
        <li>
          <b>Authorities and advisers:</b> our accountants, lawyers and
          auditors, and public authorities where the law requires it or to
          establish, exercise or defend legal claims.
        </li>
        <li>
          <b>Business transfer:</b> a buyer or successor of our business, who
          will be bound by this policy for the data transferred.
        </li>
      </ul>
      <p>
        Your data is stored in the European Union. We run the Service from
        Albania and access the data from there. Where data is transferred
        outside the European Economic Area, we take the safeguards required by
        applicable data protection law.
      </p>

      <h2>6. How long we keep data</h2>
      <ul>
        <li>
          Account data and your content: as long as your account exists. After
          the account ends we may delete them after 30 days (see the Terms).
        </li>
        <li>
          Payment and accounting records: as long as tax and accounting law
          requires.
        </li>
        <li>Activity log: 12 months, then deleted automatically.</li>
        <li>Server logs: 14 days.</li>
        <li>Sign-in cookie: up to 30 days (see the Cookie Policy).</li>
        {GA_ID && (
          <li>
            Website analytics: 14 months in Google Analytics; its cookies last up
            to 2 years unless you decline or delete them.
          </li>
        )}
        <li>
          Emails: as long as needed for the matter, and longer where needed for
          legal claims.
        </li>
        <li>
          We may keep data longer where needed to establish, exercise or defend
          legal claims, or where the law requires it.
        </li>
      </ul>

      <h2>7. Security</h2>
      <p>
        We use encrypted connections (HTTPS), hashed passwords, signed sessions,
        limits on repeated attempts, and access controls. No system is perfectly
        secure; keep your password safe and tell us at once if you suspect
        misuse of your account.
      </p>

      <h2>8. Data you store about your own customers</h2>
      <p>
        If you record your customers&apos; names, phone numbers, emails,
        addresses or other details in the Office or in projects, you decide why
        and how that data is used, and you are its controller. We process it
        only on your behalf, to provide the Service, under section 10 of the
        Terms of Service. You are responsible for having a legal basis for it
        and for informing your customers. Requests from your customers about
        that data should be made to you; we help you answer them.
      </p>

      <h2>9. Your rights</h2>
      <p>
        Under applicable data protection law (including Albanian law and, where
        it applies, the EU General Data Protection Regulation) you may ask us
        for access to your data, correction, deletion, restriction of
        processing, a copy in a portable format, and you may object to
        processing based on legitimate interest. Send your request to{" "}
        <a href={"mailto:" + LEGAL.email}>{LEGAL.email}</a> from the email
        address of your account. We may ask you to confirm your identity, and we
        answer within the time the law sets. Some rights are limited where we
        must keep data by law or for legal claims.
      </p>
      <p>
        You may also complain to a data protection supervisory authority: in
        Albania, the Information and Data Protection Commissioner; in the EU,
        the authority of the country where you live or work. We would appreciate
        the chance to resolve your concern first.
      </p>

      <h2>10. Age</h2>
      <p>
        The Service is for businesses and is not intended for anyone under 18.
      </p>

      <h2>11. Changes</h2>
      <p>
        We may update this policy. The current version is always on this page
        with its date; for significant changes we also tell account holders by
        email or in the Service.
      </p>
    </LegalPage>
  );
}
