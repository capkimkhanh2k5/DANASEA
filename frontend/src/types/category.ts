export interface CategoryDto {
  id: string;
  name: string;
  nameEn: string;
  slug: string;
  parentId?: string | null;
  iconUrl?: string;
  requiresSafetyCert?: boolean;
  isActive?: boolean;
  children?: CategoryDto[];
}
