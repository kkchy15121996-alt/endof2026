export type FooterBadgeId = "booksdom" | "kapamart" | "kapaglobal";

export interface FooterBadge {
  enabled: boolean;
  logo_url: string;
  eyebrow: string;
  title: string;
  offer: string;
  destination_url: string;
  accent_color: string;
  hub_label: string;
}

export interface FooterEcosystemBadges {
  spotlight_enabled: boolean;
  spotlight_text: string;
  badges: Record<FooterBadgeId, FooterBadge>;
}

export const DEFAULT_FOOTER_ECOSYSTEM_BADGES: FooterEcosystemBadges = {
  spotlight_enabled: true,
  spotlight_text: "Explore our sister platforms & apps · Shop books and wholesale on Booksdom · Fast local essentials on KapaMart · Learn, practice and earn KapaCoins on KapaGlobal",
  badges: {
    booksdom: {
      enabled: true,
      logo_url: "https://booksdom.com/assets/logo.png",
      eyebrow: "SHOP WHOLESALE & EXAM BOOKS ON",
      title: "Booksdom.com",
      offer: "GST Inclusive • No MOQ 1–1,000",
      destination_url: "https://booksdom.com/?ref=kapaglobal",
      accent_color: "#f59e0b",
      hub_label: "Seller / Franchise Hub",
    },
    kapamart: {
      enabled: true,
      logo_url: "https://kapamart.in/assets/logo.png",
      eyebrow: "FAST DELIVERY & ESSENTIALS ON",
      title: "KapaMart.in",
      offer: "PIN-Code Live • Vendor & Driver Apps",
      destination_url: "https://kapamart.in/?ref=kapaglobal",
      accent_color: "#84cc16",
      hub_label: "Driver / Vendor / Franchise",
    },
    kapaglobal: {
      enabled: true,
      logo_url: "",
      eyebrow: "INSTALL & EARN KAPACOINS ON",
      title: "KapaGlobal App",
      offer: "Learn • Practice • Earn KapaCoins",
      destination_url: "https://kapaglobal.in/",
      accent_color: "#38bdf8",
      hub_label: "Install / Share KapaGlobal",
    },
  },
};

export function mergeFooterEcosystemBadges(saved?: Partial<FooterEcosystemBadges>): FooterEcosystemBadges {
  const badgeEntries = saved?.badges;
  return {
    ...DEFAULT_FOOTER_ECOSYSTEM_BADGES,
    ...saved,
    badges: {
      booksdom: { ...DEFAULT_FOOTER_ECOSYSTEM_BADGES.badges.booksdom, ...badgeEntries?.booksdom },
      kapamart: { ...DEFAULT_FOOTER_ECOSYSTEM_BADGES.badges.kapamart, ...badgeEntries?.kapamart },
      kapaglobal: { ...DEFAULT_FOOTER_ECOSYSTEM_BADGES.badges.kapaglobal, ...badgeEntries?.kapaglobal },
    },
  };
}
