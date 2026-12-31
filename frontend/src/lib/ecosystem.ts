export type EcosystemBrand = "booksdom" | "kapamart";

export interface EcosystemReel {
  title: string;
  youtube_id: string;
  caption: string;
}

export interface EcosystemProduct {
  title: string;
  category: string;
  price: number;
  image_url: string;
  url: string;
  coin_reward: number;
}

export interface EcosystemHubConfig {
  headline: string;
  subheadline: string;
  website_url: string;
  reels: EcosystemReel[];
  products: EcosystemProduct[];
}

export interface EcosystemLead {
  id: string;
  brand: EcosystemBrand;
  lead_type: "seller" | "franchise";
  name: string;
  phone: string;
  email: string;
  city: string;
  organization: string;
  details: string;
  status: "New" | "Contacted" | "Approved" | "Partnered";
  created_at: string;
}

export type EcosystemHubs = Record<EcosystemBrand, EcosystemHubConfig>;

export const DEFAULT_ECOSYSTEM_HUBS: EcosystemHubs = {
  booksdom: {
    headline: "Books, learning supplies and wholesale buying—made simple.",
    subheadline: "Shop trusted study essentials or grow your publishing and distribution business.",
    website_url: "https://booksdom.com/",
    reels: [
      { title: "Wholesale unboxing", youtube_id: "", caption: "See how bulk orders are prepared." },
      { title: "School & coaching supply", youtube_id: "", caption: "Plan a dependable institutional supply." },
      { title: "Seller payouts", youtube_id: "", caption: "A walkthrough for publishers and sellers." },
    ],
    products: [
      { title: "Competitive Exam Starter Set", category: "Exam Books", price: 499, image_url: "", url: "https://booksdom.com/", coin_reward: 25 },
      { title: "Classroom & Coaching Bulk Pack", category: "Wholesale", price: 1499, image_url: "", url: "https://booksdom.com/", coin_reward: 50 },
      { title: "New Arrivals Collection", category: "New Arrivals", price: 299, image_url: "", url: "https://booksdom.com/", coin_reward: 15 },
    ],
  },
  kapamart: {
    headline: "Everyday essentials, closer and quicker.",
    subheadline: "Discover local grocery deals, student packs and neighborhood seller opportunities.",
    website_url: "https://kapamart.in/",
    reels: [
      { title: "Fast local delivery", youtube_id: "", caption: "A look at the neighborhood delivery journey." },
      { title: "Kirana partner onboarding", youtube_id: "", caption: "Bring a local store online." },
      { title: "Dark-store operations", youtube_id: "", caption: "Explore picking and dispatch workflows." },
    ],
    products: [
      { title: "Grocery & Fresh Essentials", category: "Grocery", price: 399, image_url: "", url: "https://kapamart.in/", coin_reward: 20 },
      { title: "Student Hostel Pack", category: "Student Packs", price: 699, image_url: "", url: "https://kapamart.in/", coin_reward: 35 },
      { title: "Daily Essentials Deal", category: "Best Sellers", price: 249, image_url: "", url: "https://kapamart.in/", coin_reward: 15 },
    ],
  },
};

export function ecosystemReferralUrl(configuredUrl: string, userId?: string): string {
  try {
    const url = new URL(configuredUrl);
    url.searchParams.set("ref", "kapaglobal");
    if (userId) url.searchParams.set("uid", userId);
    return url.toString();
  } catch {
    return configuredUrl;
  }
}
