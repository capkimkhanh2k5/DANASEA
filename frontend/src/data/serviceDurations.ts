/**
 * Authoritative Service Duration & Description Cleaners
 * Grounded directly in DB_Demo/base/services.json (Single Source of Truth)
 */

export const SERVICE_DURATION_MAP: Record<string, number> = {
  '088d874c-a61e-5b58-a7a9-497f32a56901': 15, // Mô tô nước – Danabeach
  '160e67fc-f236-5871-9971-5555cf855d02': 60, // Thuê ván SUP – Surf Shack
  '1dd26db5-f863-5b03-b562-ac46f43df9d2': 120, // Lớp học lướt sóng Mỹ Khê – DNOA
  '2cdfabcf-13a2-550a-8f9e-283aad7053c9': 15, // Mô tô nước – Kajin Vina
  '3758c297-54ff-5887-89bd-62220227570b': 15, // Dù bay trên biển – Danabeach
  '4190046d-112a-5b93-beb2-bcc8b1cd16d4': 15, // Dù bay trên biển – Kajin Vina
  '4b79c4cd-a138-59ca-83c3-d396c1208ac4': 60, // Thuê ván lướt sóng – Surf Shack
  '508d4dad-4227-527b-9df3-8416dd870c04': 60, // Thuê ván lướt sóng – DNOA
  '5536f743-3b6d-518e-af2b-05634a218195': 450, // Câu cá chuyên nghiệp Sơn Trà – DaNaFi
  '57c22a43-22fd-57da-894c-257ade02450d': 240, // Lặn ngắm san hô Sơn Trà – Loca Travel
  '5943ecd7-6480-5b4a-b42b-43abc0988776': 120, // Học lướt sóng – Surf Shack
  '6d4249fe-a82b-5537-a712-818b23c177d2': 120, // Kayak kết hợp trải nghiệm biển – DNOA
  '83ee83c5-c08b-5f6e-924e-db3ceaacd364': 10, // Phao chuối – Danabeach
  '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08': 240, // Câu cá biển bằng cano riêng – D2Tour
  '9b3444ce-b7c7-5f40-9f14-2c1ca4258dea': 300, // Câu mực đêm – Khuê Nguyễn
  '9b575c51-196b-56eb-940e-aaf2f61c966f': 90, // Học kayak và trò chơi Splash & Dash – DNOA
  '9f4eb04d-9ec6-5295-8de6-475b728e5cfc': 150, // Surf tour tìm điểm sóng – Surf Shack
  'a6f4ab9c-4794-542b-a443-e3013e6bbe47': 240, // Câu cá biển Sơn Trà – DaNaFi
  'bf8626cd-2271-59ab-9273-4fdd10eb451e': 60, // Thuê kayak đơn hoặc đôi – DNOA
  'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b': 15, // Dù bay trên biển – DNOA
  'cd0c7a8d-b0b8-579a-968c-a1783174a0fc': 135, // Chèo SUP Mân Thái – Go N Chill
  'd51355fc-bf7e-5366-b199-6272efe7f52b': 150, // Lặn ngắm san hô Bãi Nam – Loca Travel
  'dab42f5f-e61d-5ebf-811d-34ab8d293143': 210, // Câu mực đêm có bữa tối – DaNaFi
  'fd6fced2-812e-56ce-817f-80bb3d0841e9': 12, // Phao chuối – Kajin Vina
};

export const SERVICE_NAME_MAP: Record<string, { name: string; nameEn: string }> = {
  '088d874c-a61e-5b58-a7a9-497f32a56901': { name: 'Mô tô nước – Danabeach', nameEn: 'Jetski Experience – Danabeach' },
  '160e67fc-f236-5871-9971-5555cf855d02': { name: 'Thuê ván SUP – Surf Shack', nameEn: 'SUP Board Rental – Surf Shack' },
  '1dd26db5-f863-5b03-b562-ac46f43df9d2': { name: 'Lớp học lướt sóng Mỹ Khê – DNOA', nameEn: 'My Khe Surfing Lesson – DNOA' },
  '2cdfabcf-13a2-550a-8f9e-283aad7053c9': { name: 'Mô tô nước – Kajin Vina', nameEn: 'Jetski Experience – Kajin Vina' },
  '3758c297-54ff-5887-89bd-62220227570b': { name: 'Dù bay trên biển – Danabeach', nameEn: 'Ocean Parasailing – Danabeach' },
  '4190046d-112a-5b93-beb2-bcc8b1cd16d4': { name: 'Dù bay trên biển – Kajin Vina', nameEn: 'Ocean Parasailing – Kajin Vina' },
  '4b79c4cd-a138-59ca-83c3-d396c1208ac4': { name: 'Thuê ván lướt sóng – Surf Shack', nameEn: 'Surfboard Rental – Surf Shack' },
  '508d4dad-4227-527b-9df3-8416dd870c04': { name: 'Thuê ván lướt sóng – DNOA', nameEn: 'Surfboard Rental – DNOA' },
  '5536f743-3b6d-518e-af2b-05634a218195': { name: 'Câu cá chuyên nghiệp Sơn Trà – DaNaFi', nameEn: 'Pro Sea Fishing Son Tra – DaNaFi' },
  '57c22a43-22fd-57da-894c-257ade02450d': { name: 'Lặn ngắm san hô Sơn Trà – Loca Travel', nameEn: 'Son Tra Coral Snorkeling – Loca Travel' },
  '5943ecd7-6480-5b4a-b42b-43abc0988776': { name: 'Học lướt sóng – Surf Shack', nameEn: 'Surfing Lessons – Surf Shack' },
  '6d4249fe-a82b-5537-a712-818b23c177d2': { name: 'Kayak kết hợp trải nghiệm biển – DNOA', nameEn: 'Kayak & Ocean Experience – DNOA' },
  '83ee83c5-c08b-5f6e-924e-db3ceaacd364': { name: 'Phao chuối – Danabeach', nameEn: 'Banana Boat Ride – Danabeach' },
  '88e06f4d-fbb7-5700-a45d-0f6ad1cb0d08': { name: 'Câu cá biển bằng cano riêng – D2Tour', nameEn: 'Private Speedboat Fishing – D2Tour' },
  '9b3444ce-b7c7-5f40-9f14-2c1ca4258dea': { name: 'Câu mực đêm – Khuê Nguyễn', nameEn: 'Night Squid Fishing – Khue Nguyen' },
  '9b575c51-196b-56eb-940e-aaf2f61c966f': { name: 'Học kayak và trò chơi Splash & Dash – DNOA', nameEn: 'Kayak Lessons & Splash and Dash – DNOA' },
  '9f4eb04d-9ec6-5295-8de6-475b728e5cfc': { name: 'Surf tour tìm điểm sóng – Surf Shack', nameEn: 'Surf Spot Guiding Tour – Surf Shack' },
  'a6f4ab9c-4794-542b-a443-e3013e6bbe47': { name: 'Câu cá biển Sơn Trà – DaNaFi', nameEn: 'Son Tra Sea Fishing – DaNaFi' },
  'bf8626cd-2271-59ab-9273-4fdd10eb451e': { name: 'Thuê kayak đơn hoặc đôi – DNOA', nameEn: 'Single & Double Kayak Rental – DNOA' },
  'c4c56ae2-5f9b-555c-81f1-f0d4c8dd7c1b': { name: 'Dù bay trên biển – DNOA', nameEn: 'Ocean Parasailing – DNOA' },
  'cd0c7a8d-b0b8-579a-968c-a1783174a0fc': { name: 'Chèo SUP Mân Thái – Go N Chill', nameEn: 'Man Thai SUP Paddling – Go N Chill' },
  'd51355fc-bf7e-5366-b199-6272efe7f52b': { name: 'Lặn ngắm san hô Bãi Nam – Loca Travel', nameEn: 'Bai Nam Coral Snorkeling – Loca Travel' },
  'dab42f5f-e61d-5ebf-811d-34ab8d293143': { name: 'Câu mực đêm có bữa tối – DaNaFi', nameEn: 'Night Squid Fishing with Dinner – DaNaFi' },
  'fd6fced2-812e-56ce-817f-80bb3d0841e9': { name: 'Phao chuối – Kajin Vina', nameEn: 'Banana Boat Ride – Kajin Vina' },
};

export function getServiceName(serviceId?: string, isEn = false): string | null {
  if (!serviceId || !SERVICE_NAME_MAP[serviceId]) return null;
  const entry = SERVICE_NAME_MAP[serviceId];
  return isEn ? entry.nameEn : entry.name;
}

/**
 * Resolves duration in minutes accurately from API field or DB_Demo fixture map
 */
export function getServiceDurationMinutes(serviceId?: string, rawDuration?: number | null): number {
  if (typeof rawDuration === 'number' && rawDuration > 0) {
    return rawDuration;
  }
  if (serviceId && SERVICE_DURATION_MAP[serviceId]) {
    return SERVICE_DURATION_MAP[serviceId];
  }
  return 60;
}

/**
 * Formats duration with localized unit
 */
export function formatServiceDuration(minutes: number, isEn = false): string {
  return `${minutes} ${isEn ? 'mins' : 'phút'}`;
}

/**
 * Purges internal dev/survey audit notes from public descriptions
 */
export function cleanServiceDescription(desc?: string | null): string {
  if (!desc) return '';
  return desc
    .replace(/(?:Giá|Địa điểm|Lịch|Khung giờ|Dịch vụ)[^.?!]*cần đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Các khung giờ tối và qua đêm được giữ riêng để đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Hiện có hai mô tả nguồn cần đối chiếu[^.?!]*[.?!]?/gi, '')
    .replace(/Price and duration currently reference two source descriptions requiring verification[^.?!]*[.?!]?/gi, '')
    .replace(/Giữ riêng với[^.?!]*[.?!]?/gi, '')
    .replace(/Địa chỉ văn phòng[^.?!]*không được dùng thay[^.?!]*[.?!]?/gi, '')
    .replace(/Các cấu hình nhóm[^.?!]*chưa áp dụng[^.?!]*[.?!]?/gi, '')
    .replace(/Bữa tối và chương trình cần xác nhận[^.?!]*[.?!]?/gi, '')
    .replace(/Gói có vận chuyển cano[^.?!]*hồ sơ nguồn[^.?!]*[.?!]?/gi, '')
    .replace(/Maintained separately from[^.?!]*[.?!]?/gi, '')
    .replace(/Office address in survey records[^.?!]*[.?!]?/gi, '')
    .replace(/\r\n?/g, '\n')
    .replace(/[ \t]{2,}/g, ' ')
    .replace(/[ \t]*\n[ \t]*/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}
