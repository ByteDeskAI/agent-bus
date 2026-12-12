import type { ReactElement } from 'react';
import docsBundle from 'virtual:plugin-docs';
import siteConfig from '../plugin.site.json';
import { GuideSite, type GuideExtension, type GuideSiteProps } from './templates/GuideSite';
import type { PluginVersionMeta } from './types';

const FALLBACK_META: PluginVersionMeta = {
  name: siteConfig.name,
  version: siteConfig.version,
  tag: `v${siteConfig.version}`,
  commit: 'dev',
  builtAt: '2026-12-10T00:00:00Z',
  marketplace: siteConfig.marketplace,
  source: 'plugin.site.json',
};

const MARKETPLACE_ACTION = { label: 'Extension Marketplace', href: '/marketplace' };
const MARKETPLACE_LINKS = {
  extraNavLinks: [{ label: 'Marketplace', href: MARKETPLACE_ACTION.href, reload: true }],
  extraFooterLinks: [
    { ...MARKETPLACE_ACTION, reload: true },
    { label: 'Signed Extension Index', href: '/marketplace/index.json', reload: true },
  ],
  heroExtraAction: MARKETPLACE_ACTION,
} satisfies Pick<GuideSiteProps, 'extraNavLinks' | 'extraFooterLinks' | 'heroExtraAction'>;

// The optional guide shell takes its links from the extension.
function withMarketplace(extension: GuideExtension): GuideExtension {
  return {
    ...extension,
    navigation: [...extension.navigation, ...MARKETPLACE_LINKS.extraNavLinks],
    footerLinks: [...(extension.footerLinks ?? []), ...MARKETPLACE_LINKS.extraFooterLinks],
  };
}

export type AppProps = Partial<Pick<GuideSiteProps, 'config' | 'meta' | 'docs' | 'extension' | 'fleet'>>;

export function App({
  config = siteConfig,
  meta = typeof __PLUGIN_META__ !== 'undefined' ? __PLUGIN_META__ : FALLBACK_META,
  docs = docsBundle,
  extension,
  fleet,
}: AppProps = {}): ReactElement {
  return (
    <GuideSite
      config={config}
      meta={meta}
      docs={docs}
      extension={extension && withMarketplace(extension)}
      fleet={fleet}
      {...MARKETPLACE_LINKS}
    />
  );
}
