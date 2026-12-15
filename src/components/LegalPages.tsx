import React, { useState } from 'react';
import { api } from '../api/client';
import { AuthUser, WebsiteSettings } from '../types/platform';
import { LegalPageSlug } from './SiteFooter';

interface LegalPagesProps {
  page: LegalPageSlug;
  website: WebsiteSettings;
  currentUser: AuthUser | null;
  onChangePage: (page: LegalPageSlug) => void;
  onBackHome: () => void;
}

export const LegalPages: React.FC<LegalPagesProps> = ({
  page,
  website,
  currentUser,
  onChangePage,
  onBackHome,
}) => {
  const [name, setName] = useState(currentUser?.fullName || '');
  const [email, setEmail] = useState(currentUser?.email || '');
  const [subject, setSubject] = useState('');
  const [message, setMessage] = useState('');
  const [ticketType, setTicketType] = useState<'support' | 'dmca'>(page === 'dmca' ? 'dmca' : 'support');
  const [submitting, setSubmitting] = useState(false);
  const [feedback, setFeedback] = useState<{ ok: boolean; text: string } | null>(null);

  const pageMeta: Record<LegalPageSlug, { title: string; subtitle: string; body: string }> = {
    about: {
      title: `About ${website.siteName}`,
      subtitle: website.tagline,
      body: website.aboutContent,
    },
    contact: {
      title: 'Contact & Support',
      subtitle: `Direct inquiry & technical assistance (${website.contactEmail})`,
      body: `Reach our editorial and support desk via email at ${website.contactEmail}, by phone at ${website.contactPhone || 'support desk'}, or submit a verified ticket below.`,
    },
    privacy: {
      title: 'Privacy Policy',
      subtitle: 'Account data protection, payment verification, and user rights',
      body: website.privacyContent,
    },
    terms: {
      title: 'Terms & Conditions',
      subtitle: 'Membership rules, wallet terms, and acceptable streaming conduct',
      body: website.termsContent,
    },
    cookies: {
      title: 'Cookie Policy',
      subtitle: 'Session security cookies and advertising consent preferences',
      body: website.cookieContent,
    },
    dmca: {
      title: 'DMCA & Copyright Compliance',
      subtitle: 'Rights-holder takedown procedure and intellectual property notice',
      body: website.dmcaContent,
    },
  };

  const active = pageMeta[page];

  const handleSubmitTicket = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    setFeedback(null);
    try {
      await api.submitSupportTicket({
        contactName: name,
        contactEmail: email,
        subject,
        message,
        ticketType,
      });
      setSubject('');
      setMessage('');
      setFeedback({ ok: true, text: 'Ticket submitted. Our support team has logged your inquiry.' });
    } catch (err) {
      setFeedback({
        ok: false,
        text: err instanceof Error ? err.message : 'Unable to send support ticket.',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <main className="flex-1 max-w-5xl w-full mx-auto px-gutter-md sm:px-gutter-lg py-gutter-xl flex flex-col gap-gutter-lg">
      <div className="flex flex-wrap items-center justify-between gap-gutter-sm">
        <button
          type="button"
          onClick={onBackHome}
          className="inline-flex items-center gap-1.5 font-label text-label-md text-dark-primary hover:underline"
        >
          <span className="material-symbols-outlined text-title-md" aria-hidden="true">
            arrow_back
          </span>
          <span>Back to Catalog</span>
        </button>

        <div className="flex flex-wrap gap-1.5">
          {(['about', 'contact', 'privacy', 'terms', 'cookies', 'dmca'] as LegalPageSlug[]).map((slug) => (
            <button
              key={slug}
              type="button"
              onClick={() => onChangePage(slug)}
              className={`px-2.5 py-1 rounded font-label text-label-sm uppercase whitespace-nowrap ${
                page === slug
                  ? 'bg-dark-primary text-dark-on-primary'
                  : 'bg-dark-surface-container text-dark-on-surface-variant border border-dark-outline-variant hover:text-dark-on-surface'
              }`}
            >
              {slug}
            </button>
          ))}
        </div>
      </div>

      <article className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg sm:p-gutter-xl flex flex-col gap-gutter-md">
        <div className="flex flex-col gap-1 border-b border-dark-outline-variant pb-gutter-md">
          <h1 className="font-headline text-headline-lg text-dark-on-surface">{active.title}</h1>
          <p className="font-body text-body-md text-dark-on-surface-variant">{active.subtitle}</p>
        </div>
        <div className="font-body text-body-md text-dark-on-surface leading-relaxed whitespace-pre-line">
          {active.body}
        </div>
      </article>

      {(page === 'contact' || page === 'dmca') && (
        <section className="bg-dark-surface-container rounded-lg border border-dark-outline-variant p-gutter-lg flex flex-col gap-gutter-md">
          <h2 className="font-title text-title-lg text-dark-on-surface">
            {page === 'dmca' ? 'Submit Copyright / DMCA Notice' : 'Send Support Message'}
          </h2>
          {feedback && (
            <div
              className={`rounded px-gutter-sm py-2 font-body text-body-sm ${
                feedback.ok
                  ? 'bg-dark-primary-container/30 border border-dark-primary/40 text-dark-on-surface'
                  : 'bg-dark-error-container text-dark-on-error-container'
              }`}
            >
              {feedback.text}
            </div>
          )}
          <form onSubmit={handleSubmitTicket} className="grid grid-cols-1 sm:grid-cols-2 gap-gutter-sm">
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-dark-on-surface">Full Name</span>
              <input
                type="text"
                required
                value={name}
                onChange={(e) => setName(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1">
              <span className="font-label text-label-md text-dark-on-surface">Email Address</span>
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-label text-label-md text-dark-on-surface">Inquiry Type</span>
              <select
                value={ticketType}
                onChange={(e) => setTicketType(e.target.value as 'support' | 'dmca')}
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              >
                <option value="support">General Support &amp; Billing</option>
                <option value="dmca">DMCA / Copyright Notice</option>
              </select>
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-label text-label-md text-dark-on-surface">Subject</span>
              <input
                type="text"
                required
                value={subject}
                onChange={(e) => setSubject(e.target.value)}
                placeholder="Brief summary of your inquiry"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              />
            </label>
            <label className="flex flex-col gap-1 sm:col-span-2">
              <span className="font-label text-label-md text-dark-on-surface">Message</span>
              <textarea
                rows={4}
                required
                value={message}
                onChange={(e) => setMessage(e.target.value)}
                placeholder="Provide clear details so our team can assist promptly"
                className="rounded bg-dark-surface-container-lowest border border-dark-outline-variant px-3 py-2 text-body-md text-dark-on-surface focus:border-dark-primary focus:outline-none"
              />
            </label>
            <div className="sm:col-span-2 flex justify-end">
              <button
                type="submit"
                disabled={submitting}
                className="px-gutter-lg py-2.5 rounded bg-dark-primary text-dark-on-primary font-label text-label-lg hover:bg-dark-primary-container hover:text-dark-on-primary-container disabled:opacity-60"
              >
                {submitting ? 'Submitting...' : 'Submit Ticket'}
              </button>
            </div>
          </form>
        </section>
      )}
    </main>
  );
};
