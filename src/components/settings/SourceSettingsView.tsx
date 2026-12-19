import React from 'react';
import { CheckCircle2, Globe, Link2 } from 'lucide-react';
import { AnimeWorldScraper } from '@/services/scraper/animeworld-scraper';
import { AppStorage } from '@/services/storage/app-storage';
import { getContrastTextColor, useTheme } from '@/theme';
import { SettingsHeader } from './SettingsChrome';
import styles from './settings.module.css';

export const QUICK_DOMAINS = ['ac', 'so', 'tv'] as const;

export interface SourceSettingsViewProps {
  onBack: () => void;
}

export const SourceSettingsView: React.FC<SourceSettingsViewProps> = ({ onBack }) => {
  const { theme } = useTheme();
  const primaryContrast = getContrastTextColor(theme.colors.primary);

  const [selectedTld, setSelectedTld] = React.useState<string>(() => AppStorage.getTld());
  const [customUrl, setCustomUrl] = React.useState<string>(() => {
    const current = AppStorage.getSettings();
    return current.customDomain || `https://www.animeworld.${current.tld}`;
  });
  const [hasCustomDomain, setHasCustomDomain] = React.useState<boolean>(() =>
    Boolean(AppStorage.getSettings().customDomain)
  );
  const [notice, setNotice] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  React.useEffect(() => {
    return AppStorage.addSettingsListener((next) => {
      setSelectedTld(next.tld);
      setHasCustomDomain(Boolean(next.customDomain));
      setCustomUrl(next.customDomain || `https://www.animeworld.${next.tld}`);
    });
  }, []);

  const handleSelectQuickDomain = (domain: string) => {
    setError(null);
    AppStorage.setTld(domain);
    AnimeWorldScraper.setTld(domain);
    const nextUrl = `https://www.animeworld.${domain}`;
    setSelectedTld(domain);
    setHasCustomDomain(false);
    setCustomUrl(nextUrl);
    setNotice(`SORGENTE AGGIORNATA A .${domain.toUpperCase()}`);
  };

  const handleApplyCustomUrl = () => {
    setError(null);
    const trimmed = customUrl.trim();
    if (!trimmed) {
      setError('INSERISCI UN DOMINIO O URL VALIDO.');
      return;
    }

    try {
      const normalized = /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
      const parsed = new URL(normalized);
      if (!parsed.hostname || !parsed.hostname.includes('.')) {
        setError('HOSTNAME NON VALIDO.');
        return;
      }
      AnimeWorldScraper.setBaseUrl(parsed.origin);
      AppStorage.setCustomDomain(parsed.origin);
      const tld = AppStorage.getTld();
      setSelectedTld(tld);
      setHasCustomDomain(true);
      setCustomUrl(parsed.origin);
      setNotice(`DOMINIO PERSONALIZZATO SALVATO: ${parsed.hostname.toUpperCase()}`);
    } catch {
      setError('FORMATO URL NON VALIDO.');
    }
  };

  return (
    <section aria-label="SORGENTE E DOMINIO" className={styles.pageContainer}>
      <SettingsHeader
        title="SORGENTE & DOMINIO"
        subtitle="SELEZIONE TLD ANIMEWORLD E PROTOCOL HANDLER DESKTOP"
        onBack={onBack}
      />

      <div className={styles.cardsGrid}>
        <div className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Globe
              size={15}
              style={{ color: theme.colors.primary, verticalAlign: 'middle', marginRight: 6 }}
              aria-hidden="true"
            />
            SORGENTE ANIMEWORLD
          </h2>
          <p className={styles.cardDesc}>
            CAMBIA IL TLD RAPIDO OPPURE SPECIFICA UN MIRROR / DOMINIO PERSONALIZZATO IN CASO DI BLOCCO DNS.
          </p>

          <div className={styles.chipRow}>
            {QUICK_DOMAINS.map((domain) => {
              const active = !hasCustomDomain && selectedTld === domain;
              return (
                <button
                  key={domain}
                  type="button"
                  className={styles.chip}
                  data-testid={`source-tld-${domain}`}
                  style={
                    active
                      ? {
                          backgroundColor: theme.colors.primary,
                          borderColor: theme.colors.primary,
                          color: primaryContrast,
                        }
                      : undefined
                  }
                  onClick={() => handleSelectQuickDomain(domain)}
                  aria-pressed={active}
                >
                  .{domain.toUpperCase()}
                </button>
              );
            })}
          </div>

          <div className={`${styles.inputRow} ${styles.cardFooter}`}>
            <input
              type="url"
              className={styles.textInput}
              value={customUrl}
              onChange={(e) => setCustomUrl(e.target.value)}
              placeholder="HTTPS://WWW.ANIMEWORLD.SO"
              aria-label="DOMINIO PERSONALIZZATO ANIMEWORLD"
              data-testid="source-custom-url-input"
              onKeyDown={(e) => {
                if (e.key === 'Enter') handleApplyCustomUrl();
              }}
            />
            <button
              type="button"
              className={styles.primaryBtn}
              style={{ backgroundColor: theme.colors.primary, color: primaryContrast }}
              onClick={handleApplyCustomUrl}
              data-testid="source-apply-btn"
            >
              APPLICA
            </button>
          </div>

          {notice && (
            <div className={styles.noticeBox} role="status" data-testid="source-notice">
              <CheckCircle2 size={14} aria-hidden="true" />
              <span>{notice}</span>
            </div>
          )}

          {error && (
            <div className={styles.errorBox} role="alert" data-testid="source-error">
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className={styles.card}>
          <h2 className={styles.cardTitle}>
            <Link2
              size={15}
              style={{ color: theme.colors.primary, verticalAlign: 'middle', marginRight: 6 }}
              aria-hidden="true"
            />
            SCHEMI DEEP-LINK DESKTOP REGISTRATI
          </h2>
          <p className={styles.cardDesc}>
            KUROTV DESKTOP REGISTRA I PROTOCOLLI NATIVI TRAMITE TAURI SINGLE-INSTANCE PER EVITARE FINESTRE DUPLICATE E CHIEDE SEMPRE CONFERMA PER AZIONI KUROSYNC.
          </p>
          <div className={`${styles.metaGrid} ${styles.cardFooter}`}>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>PROTOCOLLO APP &amp; OAUTH</span>
              <span className={styles.metaValue}>KUROTV:// (MAL CALLBACK, PAIR, CONNECT)</span>
            </div>
            <div className={styles.metaItem}>
              <span className={styles.metaLabel}>PROTOCOLLO SINCRONIZZAZIONE</span>
              <span className={styles.metaValue}>KUROSYNC:// (PAIR, CONNECT)</span>
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};
