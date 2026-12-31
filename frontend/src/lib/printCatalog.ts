export type PrintService = {
  id: string;
  slug: string;
  name: string;
  icon: string;
  thumbnail_url: string;
  rate_unit: "page" | "item";
  base_rate: number;
  bw_per_page: number;
  colour_per_page: number;
  tag: string;
  active: boolean;
};

export type PrintCategory = {
  id: string;
  slug: string;
  name: string;
  icon: string;
  thumbnail_url: string;
  tag: string;
  base_rate?: number;
  active: boolean;
  services: PrintService[];
};

export type PrintCatalog = {
  categories: PrintCategory[];
};
