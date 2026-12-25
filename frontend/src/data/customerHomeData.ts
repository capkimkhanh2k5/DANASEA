export interface FlashSaleExperience {
  id: string;
  title: string;
  titleEn: string;
  category: string;
  categoryEn: string;
  location: string;
  locationEn: string;
  duration: string;
  durationEn: string;
  originalPrice: number;
  salePrice: number;
  discountPercent: number;
  rating: number;
  reviewCount: number;
  slotsLeft: number;
  totalSlots: number;
  badge?: string;
  badgeEn?: string;
  imageUrl: string;
  videoUrl?: string | null;
  endTime?: string;
}

export interface ActivityCardData {
  id: string;
  slug?: string;
  title: string;
  titleEn: string;
  category: string;
  categoryEn: string;
  location: string;
  duration: string;
  durationEn: string;
  price: number;
  originalPrice?: number | null;
  flashSalePercent?: number;
  flashSaleEndTime?: string | null;
  vendorVoucherLabelVi?: string | null;
  vendorVoucherLabelEn?: string | null;
  estimatedAfterVoucherPrice?: number | null;
  rating: number;
  reviewCount: number;
  badge?: string;
  badgeEn?: string;
  imageUrl: string;
  videoUrl?: string | null;
}

export interface CoastalBayData {
  id: string;
  name: string;
  nameEn: string;
  tagline: string;
  taglineEn: string;
  bestTime: string;
  bestTimeEn: string;
  waterDepth: string;
  tideCondition: string;
  tideConditionEn: string;
  imageUrl: string;
  tourCount: number;
}

export interface OceanSportShowcase {
  id: string;
  index: string;
  name: string;
  nameEn: string;
  level: string;
  levelEn: string;
  description: string;
  descriptionEn: string;
  highlights: string[];
  highlightsEn: string[];
  startingPrice: number;
  imageUrl: string;
}
