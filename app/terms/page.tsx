"use client";
/** Terms of Service. Business details: lib/legal.ts. */
import { LegalPage } from "@/components/site/legal-page";
import { LEGAL } from "@/lib/legal";

export default function Terms() {
  return (
    <LegalPage title="Terms of Service">
      <h2>1. Who we are and what these Terms cover</h2>
      <p>
        Jeo Stone Studio is provided by {LEGAL.company}, registration number {LEGAL.registration}, {LEGAL.address} (&ldquo;we&rdquo;, &ldquo;us&rdquo;). These Terms govern your use
        of the website {LEGAL.website}, the online studio, the Office, the desktop app, customer approval links and every related service (together, the &ldquo;Service&rdquo;).
      </p>
      <p>
        By creating an account, ticking the acceptance box, or using the Service, you accept these Terms on behalf of yourself and the business you represent
        (&ldquo;you&rdquo;). If you do not accept them, do not use the Service.
      </p>

      <h2>2. Business use only</h2>
      <p>
        The Service is made for stone fabricators and other professionals. You confirm that you use it for your trade, business or profession and not as a
        consumer. Laws that protect consumers therefore do not apply to this contract, to the extent the law allows. If you use the Service on behalf of a
        company, you confirm that you are authorised to bind that company.
      </p>

      <h2>3. A planning tool: your responsibility for every cut</h2>
      <p>
        The Service is a planning and visualisation tool. Layouts, cut lists, DXF files, 3D models, quotes, measurements, placement checks and every other
        output are planning aids only. They are not machine-ready production data and they are not professional, engineering or installation advice.
      </p>
      <ul>
        <li>You must check every measurement, piece, opening, edge, angle and allowance on site and before cutting.</li>
        <li>Slab photos, perspective correction, defect marking, colours and the 3D preview can differ from the real stone.</li>
        <li>
          You alone are responsible for your quotes, prices, taxes, orders, the material you cut, the work you deliver and your agreements with your own
          customers.
        </li>
        <li>
          We are not responsible for broken, wasted or wrongly cut stone, remakes, installation problems, delays or claims from your customers, however they
          arise from the use of the Service.
        </li>
      </ul>

      <h2>4. Your account</h2>
      <ul>
        <li>Give true and complete information, and keep it up to date.</li>
        <li>
          Keep your password secret. You are responsible for everything done with your account, including by team members you invite, until you tell us of
          any misuse.
        </li>
        <li>One account belongs to one business. You may not share, sell or transfer your account or licence.</li>
      </ul>

      <h2>5. Free trial</h2>
      <p>
        We may offer a free trial for a limited time. We may change, shorten or end trials, or refuse a trial, at any time and without giving reasons. At the
        end of the trial the Service is limited until you buy a plan.
      </p>

      <h2>6. Plans, prices and payment</h2>
      <ul>
        <li>Plans, prices and the number of computers included are shown on the website and on your account page when you buy.</li>
        <li>All fees are payable in advance, by bank transfer, by card through POK, or another method we accept. Your licence is activated or extended once the payment arrives.</li>
        <li>Prices do not include VAT or other taxes, unless stated. You pay any bank charges and taxes due.</li>
        <li>
          <b>No refunds.</b> All payments are final. Fees are not refundable, in whole or in part, for any reason, including unused time, unused computers,
          early cancellation, a downgrade, dissatisfaction, or suspension or closure of your account, except only where a refund is required by mandatory law.
        </li>
        <li>
          We may change prices and plans. A new price applies from your next renewal; we tell you at least 30 days before it applies to you. If you do not
          agree, do not renew.
        </li>
        <li>If you do not pay on time, we may limit or suspend the Service until payment is received.</li>
      </ul>

      <h2>7. Licence to use the Service and the desktop app</h2>
      <p>
        While your account is active and paid, we give you a limited, non-exclusive, non-transferable, revocable right to use the Service for your internal
        business purposes, on the number of computers your plan includes. The desktop app checks your licence; without a successful check it works for a
        limited time, then opens projects in view-only mode until it can check again.
      </p>
      <p>You may not, and may not allow anyone to:</p>
      <ul>
        <li>copy, modify, resell, rent, sublicense or distribute the Service or the desktop app;</li>
        <li>decompile, reverse engineer or disassemble it, except where the law expressly allows this despite this restriction;</li>
        <li>remove, bypass or tamper with the licence check, the device limit or any security or protection measure;</li>
        <li>use the Service to build a competing product, or extract its content, design or data by automated means;</li>
        <li>use the Service for anything unlawful, or upload content that infringes others&apos; rights or contains malware;</li>
        <li>overload, disrupt or try to gain unauthorised access to the Service, its servers or other users&apos; data.</li>
      </ul>

      <h2>8. Ownership</h2>
      <p>
        The Service, the desktop app, their software, design, texts, graphics, logos and all improvements belong to us or our licensors, and all rights in them
        are reserved. &ldquo;Jeo Stone Studio&rdquo; and its logo are our brand; you may not use them without our written permission. These Terms do not transfer
        any of these rights to you.
      </p>
      <p>
        If you send us ideas, suggestions or feedback, we may use them freely, without any obligation or payment to you.
      </p>

      <h2>9. Your content</h2>
      <p>
        Your projects, slab photos, customer details, prices and other content you put in the Service (&ldquo;Your Content&rdquo;) remain yours. You give us a
        worldwide, royalty-free licence to host, store, copy, process, transmit and display Your Content as needed to provide, secure and improve the Service,
        and to show it to the people you share it with (for example through a customer approval link).
      </p>
      <p>
        You confirm that you have the rights and permissions needed for Your Content, including the consent or other legal basis needed for the personal data
        of your own customers. We may create anonymous, aggregated statistics from the use of the Service that do not identify you or any person, and use them
        for any purpose.
      </p>
      <p>
        <b>Backups are your responsibility.</b> The Service offers project backups with slab photos; keep your own copies of important work. We do not
        guarantee that Your Content will never be lost or damaged.
      </p>

      <h2>10. Personal data of your customers</h2>
      <p>
        When you store details of your own customers in the Service (names, phone numbers, emails, addresses, notes, approval answers), you are the controller of
        that data and we process it on your behalf, as your processor. We process it only to provide the Service and on your documented instructions as set out
        in these Terms; keep it confidential; protect it with appropriate security; use subprocessors only under equivalent obligations (currently our hosting
        provider, {LEGAL.hosting}); help you, at your cost, to answer requests from the people concerned; tell you without undue delay of a personal data
        breach affecting it; and delete it after the end of the contract as described in section 13. You may object to a new subprocessor by ending your plan.
        Our Privacy Policy describes the data we process for our own purposes.
      </p>

      <h2>11. Availability and changes to the Service</h2>
      <p>
        We work to keep the Service available and secure, but we provide it &ldquo;as is&rdquo; and &ldquo;as available&rdquo;. We do not promise that it will
        be uninterrupted, error-free, always compatible with your devices, or suitable for a particular purpose. We may carry out maintenance, and we may change,
        add or remove features at any time. We may suspend the Service immediately if this is needed for security, to prevent harm, or because the law
        requires it.
      </p>

      <h2>12. Limitation of liability</h2>
      <p>To the fullest extent permitted by law:</p>
      <ul>
        <li>
          We give no warranties, express or implied, including about accuracy, merchantability, fitness for a particular purpose or non-infringement, other
          than those expressly stated in these Terms.
        </li>
        <li>
          We are not liable for indirect or consequential loss, loss of profit, revenue, business, contracts, goodwill or data, wasted material or stone, cost
          of remakes or replacement work, or claims from your customers or other third parties.
        </li>
        <li>
          Our total liability for all claims arising out of or in connection with the Service or these Terms, together, is limited to the fees you actually
          paid us in the 12 months before the event that caused the claim; for free use, including the trial, it is limited to EUR 50.
        </li>
        <li>Any claim must be brought within one year after you became aware, or should have become aware, of the event giving rise to it.</li>
      </ul>
      <p>Nothing in these Terms limits liability that cannot be limited by law, such as liability for intent or gross negligence.</p>

      <h2>13. Indemnity</h2>
      <p>
        You will defend, indemnify and hold us harmless from all claims, damages, losses, fines, costs and expenses (including reasonable legal fees) arising
        from Your Content, your use of the Service, your work, products and services for your customers, your breach of these Terms, or your breach of any law
        or third-party rights.
      </p>

      <h2>14. Suspension and termination</h2>
      <ul>
        <li>You may stop using the Service at any time. Paid periods are not refunded, in whole or in part (section 6).</li>
        <li>
          We may suspend or close your account immediately if you breach these Terms, do not pay, misuse the Service, or if we must do so by law. We may also
          end the Service for you, or end the Service entirely, for any reason with 30 days&apos; notice. In every case no fees are refunded (section 6).
        </li>
        <li>
          After your account ends, you can ask us for an export of your projects within 30 days. After that we may delete your account and Your Content
          permanently, except where we must keep data by law.
        </li>
        <li>Sections 3, 8, 9, 12, 13, 15 and 16 continue to apply after termination.</li>
      </ul>

      <h2>15. Changes to these Terms</h2>
      <p>
        We may change these Terms. We publish the new version on this page with a new date and, for significant changes, tell you by email or in the Service
        at least 14 days before they apply. If you continue to use the Service after that, you accept the new Terms; if you do not agree, stop using the
        Service before they apply.
      </p>

      <h2>16. General</h2>
      <ul>
        <li>
          <b>Law and courts.</b> These Terms and any dispute about them or the Service are governed by the law of the Republic of Albania, excluding its
          conflict-of-law rules and the UN Convention on Contracts for the International Sale of Goods. The courts of {LEGAL.courts} have exclusive jurisdiction.
        </li>
        <li>
          <b>Force majeure.</b> We are not liable for failure or delay caused by events beyond our reasonable control, including outages of hosting, networks or
          power, attacks, natural disasters, war or government action.
        </li>
        <li>
          <b>Transfer.</b> We may transfer our rights and obligations under these Terms, for example in a sale or reorganisation of our business. You may not
          transfer yours without our written consent.
        </li>
        <li>
          <b>Reference.</b> We may name your business as a customer of Jeo Stone Studio. Tell us if you do not want this and we will stop.
        </li>
        <li>
          <b>Notices.</b> We send notices to the email address of your account; you send them to {LEGAL.email}. Notices by email are valid written notices.
        </li>
        <li>
          <b>Entire agreement.</b> These Terms, the Privacy Policy and the Cookie Policy are the whole agreement between you and us about the Service. Your own
          terms and conditions do not apply, even if you send them to us.
        </li>
        <li>
          <b>Severability and waiver.</b> If a provision is found invalid, it is limited to the minimum extent necessary and the rest remains in force. Not
          enforcing a right is not a waiver of it.
        </li>
        <li>
          <b>Language.</b> These Terms are written in English. If they are translated, the English version prevails.
        </li>
      </ul>

      <h2>17. Contact</h2>
      <p>
        {LEGAL.company}, {LEGAL.address}. Email: <a href={"mailto:" + LEGAL.email}>{LEGAL.email}</a>.
      </p>
    </LegalPage>
  );
}
