import { useState, useRef, useEffect, type ReactNode } from 'react';
import {
  FaTerminal,
  FaRobot,
  FaQuestionCircle,
  FaLayerGroup,
  FaCogs,
  FaShieldAlt,
  FaHeart,
  FaCheck,
  FaCopy,
  FaCompass,
} from 'react-icons/fa';
import seoData from '../generated/seoDocumentation.json';
import pkg from '../../package.json';
import {
  ECOSYSTEM_LINKS,
  STUDIO_SECTIONS,
  type StudioSectionMeta,
} from '../utils/constants';
import { trackEvent } from '../utils/analytics';
import { DevCard } from './DevCard/DevCard';
import {
  StickyScrollTable,
  type StickyScrollTableColumn,
} from './StickyScrollTable/StickyScrollTable';
import { StickyHeader } from './StickyHeader/StickyHeader';
import { StarButton } from './StarButton';
import './SeoContent.scss';

type FormatComparisonItem = (typeof seoData.formatComparisons)[number];

const FORMAT_TABLE_COLUMNS: readonly StickyScrollTableColumn<FormatComparisonItem>[] =
  [
    {
      key: 'format',
      header: 'Format',
      renderCell: (item) => (
        <span className={`format-badge format-${item.format.toLowerCase()}`}>
          {item.format}
        </span>
      ),
    },
    {
      key: 'codec',
      header: 'Codec / Standard',
      renderCell: (item) => <code>{item.codec}</code>,
    },
    {
      key: 'transparency',
      header: 'Alpha Transparency',
      renderCell: (item) => (
        <span
          className={
            item.transparency.startsWith('Yes') ? 'status-yes' : 'status-no'
          }
        >
          {item.transparency}
        </span>
      ),
    },
    {
      key: 'qualityLevels',
      header: 'Quality Presets',
      renderCell: (item) => item.qualityLevels,
    },
    {
      key: 'bestFor',
      header: 'Best Used For',
      renderCell: (item) => item.bestFor,
    },
    {
      key: 'description',
      header: 'Details',
      cellClassName: 'format-table-details-col',
      renderCell: (item) => item.description,
    },
  ];

interface SeoSectionProps {
  section: StudioSectionMeta;
  icon: ReactNode;
  title: ReactNode;
  className?: string;
  beforeHeader?: ReactNode;
  children: ReactNode;
}

/** Sticky section wrapper that measures its h2 header height into `--block-header-height` for nested sticky bars. */
const SeoSection = ({
  section,
  icon,
  title,
  className = '',
  beforeHeader,
  children,
}: SeoSectionProps) => {
  const sectionRef = useRef<HTMLElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const sectionEl = sectionRef.current;
    const headerEl = headerRef.current;
    if (typeof window === 'undefined' || !sectionEl || !headerEl) return;

    const syncHeight = () => {
      const height = headerEl.getBoundingClientRect().height;
      if (height > 0) {
        sectionEl.style.setProperty('--block-header-height', `${height}px`);
      }
    };

    syncHeight();
    window.addEventListener('resize', syncHeight);

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(syncHeight);
      observer.observe(headerEl);
    }

    return () => {
      window.removeEventListener('resize', syncHeight);
      observer?.disconnect();
    };
  }, []);

  return (
    <section
      ref={sectionRef}
      id={section.id}
      className={`seo-block ${className}`.trim()}
      aria-labelledby={section.titleId}
    >
      {beforeHeader}
      <StickyHeader ref={headerRef} className="block-header">
        {icon}
        <h2 id={section.titleId}>{title}</h2>
      </StickyHeader>
      {children}
    </section>
  );
};

export const SeoContent = () => {
  const [isPromptCopied, setIsPromptCopied] = useState(false);
  const promptTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  useEffect(() => {
    return () => {
      if (promptTimeoutRef.current) {
        clearTimeout(promptTimeoutRef.current);
      }
    };
  }, []);

  const handleCopyPrompt = async (promptText: string) => {
    try {
      await navigator.clipboard.writeText(promptText);
      setIsPromptCopied(true);
      if (promptTimeoutRef.current) {
        clearTimeout(promptTimeoutRef.current);
      }
      promptTimeoutRef.current = setTimeout(() => {
        setIsPromptCopied(false);
      }, 2000);
    } catch {
      // fallback
    }
  };
  return (
    <section
      className="seo-content"
      aria-label="Comprehensive Documentation and Format Guide"
    >
      <div className="seo-container">
        {/* Key Features Grid */}
        <SeoSection
          section={STUDIO_SECTIONS.why}
          icon={<FaShieldAlt className="block-icon" />}
          title="Why Use SVG to Video?"
        >
          <div className="features-grid">
            {seoData.features.map((feat) => (
              <article key={feat.title} className="feature-item">
                <h3>{feat.title}</h3>
                <p dangerouslySetInnerHTML={{ __html: feat.descriptionHtml }} />
              </article>
            ))}
          </div>
        </SeoSection>

        {/* How It Works / Step Guide */}
        <SeoSection
          section={STUDIO_SECTIONS.howToConvert}
          icon={<FaCogs className="block-icon" />}
          title={
            <>How to Convert Animated SVGs (CSS &amp; SMIL) &amp; Lottie</>
          }
        >
          <ol className="steps-container">
            {seoData.quickStartSteps.map((stepHtml, index) => (
              <li key={index} className="step-card">
                <span className="step-num" aria-hidden="true">
                  {index + 1}
                </span>
                <p
                  className="step-text"
                  dangerouslySetInnerHTML={{ __html: stepHtml }}
                />
              </li>
            ))}
          </ol>
        </SeoSection>

        {/* Format Comparison Table */}
        <SeoSection
          section={STUDIO_SECTIONS.formats}
          icon={<FaLayerGroup className="block-icon" />}
          title={<>Supported Output Formats &amp; Specifications</>}
        >
          <StickyScrollTable
            columns={FORMAT_TABLE_COLUMNS}
            rows={seoData.formatComparisons}
            getRowKey={(item) => item.format}
            ariaLabel="Supported output formats"
            scrollLeftLabel="Scroll output formats table left"
            scrollRightLabel="Scroll output formats table right"
            tableClassName="format-table"
          />
        </SeoSection>

        {/* CLI & MCP Developer Integration */}
        <SeoSection
          section={STUDIO_SECTIONS.automation}
          icon={<FaTerminal className="block-icon" />}
          title={<>Developer CLI, Docker &amp; Model Context Protocol (MCP)</>}
        >
          <div className="automation-sections">
            {/* Sub-section 1: CLI & Docker Automation */}
            <div className="automation-subblock">
              <StickyHeader className="automation-subblock__header">
                <FaTerminal className="subblock-icon" />
                <h3>CLI &amp; Docker Automation</h3>
              </StickyHeader>

              {seoData.cliSection?.descriptionHtml && (
                <div
                  className="automation-description"
                  dangerouslySetInnerHTML={{
                    __html: seoData.cliSection.descriptionHtml,
                  }}
                />
              )}

              {seoData.cliSection?.prerequisitesHtml && (
                <div
                  className="automation-prereq"
                  dangerouslySetInnerHTML={{
                    __html: seoData.cliSection.prerequisitesHtml,
                  }}
                />
              )}

              {seoData.cliSection?.commands &&
              seoData.cliSection.commands.length > 0 ? (
                <DevCard
                  tabs={seoData.cliSection.commands.map((cmd) => ({
                    id: cmd.id,
                    label: cmd.label,
                    snippet: cmd.command,
                    language: 'bash',
                    snippetAriaLabel: `${cmd.label}: ${cmd.comment}`,
                    copyAriaLabel: `Copy ${cmd.label} command`,
                  }))}
                />
              ) : (
                <DevCard
                  title="CLI &amp; Docker Automation"
                  icon={<FaTerminal />}
                  snippet={seoData.cliSnippet}
                  snippetAriaLabel="CLI & Docker automation commands"
                  copyAriaLabel="Copy CLI snippet"
                />
              )}

              <div className="automation-docs-link">
                <a
                  href={ECOSYSTEM_LINKS.cliDocs}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View full CLI reference (all flags &amp; options)
                </a>
              </div>
            </div>

            {/* Sub-section 2: AI Agent & MCP Integration */}
            <div className="automation-subblock">
              <StickyHeader className="automation-subblock__header">
                <FaRobot className="subblock-icon" />
                <h3>AI Agent &amp; MCP Integration</h3>
              </StickyHeader>

              {seoData.mcpSection?.descriptionHtml && (
                <div
                  className="automation-description"
                  dangerouslySetInnerHTML={{
                    __html: seoData.mcpSection.descriptionHtml,
                  }}
                />
              )}

              <div className="mcp-steps">
                <div className="mcp-step">
                  <span className="mcp-step__label">
                    1. Add to MCP Server Configuration
                  </span>
                  <DevCard
                    title="MCP Server Configuration"
                    icon={<FaRobot />}
                    snippet={
                      seoData.mcpSection?.configSnippet || seoData.mcpSnippet
                    }
                    language="json"
                    snippetAriaLabel="MCP server configuration JSON"
                    copyAriaLabel="Copy MCP configuration"
                  />
                </div>

                {seoData.mcpSection?.promptQuery && (
                  <div className="mcp-step">
                    <span className="mcp-step__label">
                      2. Prompt your AI Assistant
                    </span>
                    <div className="agent-query-box">
                      <blockquote className="agent-query-text">
                        &ldquo;{seoData.mcpSection.promptQuery}&rdquo;
                      </blockquote>
                      <button
                        type="button"
                        className="copy-prompt-btn"
                        onClick={() =>
                          handleCopyPrompt(seoData.mcpSection.promptQuery)
                        }
                        aria-label="Copy prompt"
                        title="Copy prompt"
                      >
                        {isPromptCopied ? (
                          <>
                            <FaCheck size={11} /> Copied!
                          </>
                        ) : (
                          <>
                            <FaCopy size={11} /> Copy
                          </>
                        )}
                      </button>
                    </div>
                  </div>
                )}
              </div>

              <div className="automation-docs-link">
                <a
                  href={ECOSYSTEM_LINKS.mcpGuide}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  View full MCP setup &amp; schema guide
                </a>
              </div>
            </div>

            {/* Sub-section 3: Interactive MCP Playgrounds */}
            <div className="automation-subblock">
              <StickyHeader className="automation-subblock__header">
                <FaCompass className="subblock-icon" />
                <h3>
                  {seoData.mcpPlaygroundsSection?.title ||
                    'Interactive MCP Playgrounds'}
                </h3>
              </StickyHeader>

              {seoData.mcpPlaygroundsSection?.descriptionHtml && (
                <div
                  className="automation-description"
                  dangerouslySetInnerHTML={{
                    __html: seoData.mcpPlaygroundsSection.descriptionHtml,
                  }}
                />
              )}

              {seoData.mcpPlaygroundsSection?.playgrounds && (
                <div className="playgrounds-grid">
                  {seoData.mcpPlaygroundsSection.playgrounds.map((item) => (
                    <div key={item.id} className="playground-card">
                      <div className="playground-card__header">
                        <span className="playground-card__badge">
                          {item.badge}
                        </span>
                        <h4>{item.name}</h4>
                      </div>
                      <p className="playground-card__desc">
                        {item.description}
                      </p>
                      <a
                        href={item.url}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="playground-card__link"
                      >
                        Open {item.name}
                      </a>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        </SeoSection>

        {/* FAQ Section */}
        <SeoSection
          section={STUDIO_SECTIONS.faq}
          icon={<FaQuestionCircle className="block-icon" />}
          title="Frequently Asked Questions"
        >
          <div className="faq-sections">
            {seoData.faqCategories && seoData.faqCategories.length > 0 ? (
              seoData.faqCategories.map((group) => (
                <div key={group.category} className="faq-category-block">
                  <StickyHeader as="h3" className="faq-category-title">
                    {group.category}
                  </StickyHeader>
                  <div className="faq-grid">
                    {group.items.map((item) => (
                      <article key={item.question} className="faq-item">
                        <h4>{item.question}</h4>
                        <p
                          dangerouslySetInnerHTML={{
                            __html: item.answerHtml,
                          }}
                        />
                      </article>
                    ))}
                  </div>
                </div>
              ))
            ) : (
              <div className="faq-grid">
                {seoData.faq.map((item) => (
                  <article key={item.question} className="faq-item">
                    <h4>{item.question}</h4>
                    <p dangerouslySetInnerHTML={{ __html: item.answerHtml }} />
                  </article>
                ))}
              </div>
            )}
          </div>
        </SeoSection>

        {/* Support & Community Section */}
        <SeoSection
          section={STUDIO_SECTIONS.support}
          className="support-section"
          icon={<FaHeart className="block-icon support-icon" />}
          title={<>Support SVG to Video &amp; Star on GitHub</>}
          beforeHeader={
            /* Backward compatibility anchor for existing #sponsor links */
            <span id="sponsor" className="anchor-alias" aria-hidden="true" />
          }
        >
          <div className="support-cards-grid">
            <div className="support-card star-card">
              <h3>Star on GitHub</h3>
              <p className="support-text">
                If you find SVG to Video helpful, give it a star on GitHub! It
                helps other developers discover the tool and motivates continued
                development.
              </p>
              <div className="support-action">
                <StarButton size="medium" location="seo-content" />
              </div>
            </div>

            <div className="support-card sponsor-card">
              <h3>Sponsor Development</h3>
              <p className="support-text">
                SVG to Video is 100% free, open source, and released under the
                MIT License. It runs entirely in your browser without server
                uploads, cookies, or personal data collection (see our{' '}
                <a
                  href={ECOSYSTEM_LINKS.analyticsDocs}
                  target="_blank"
                  rel="noopener noreferrer"
                >
                  privacy and cookie-less analytics policy
                </a>
                ). Your sponsorship directly fuels development, helps maintain
                cross-browser format support, and keeps this tool accessible to
                creators worldwide.
              </p>
              <div className="support-action">
                <a
                  href={pkg.funding.url}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="sponsor-action-btn"
                  onClick={() => {
                    trackEvent('click-sponsor', { location: 'seo-content' });
                  }}
                >
                  <FaHeart className="icon-heart" /> Sponsor me on GitHub
                </a>
              </div>
            </div>
          </div>
        </SeoSection>
      </div>
    </section>
  );
};
