package com.danasea.backend.modules.service.application.api;

import java.util.Arrays;
import java.util.Map;
import java.util.Set;
import java.util.function.Function;
import java.util.stream.Collectors;

/** Customer-facing travel interests and the catalog categories they can boost. */
public enum TravelInterestTopic {
    RELAX("relax", "Thư giãn bên biển", "Relax by the sea",
            "du-thuyen-ngam-hoang-hon", "cau-ca-bien", "cau-muc-dem"),
    ACTIVE("active", "Vận động ngoài trời", "Get active outdoors",
            "cheo-sup-kayak", "thue-sup", "thue-kayak", "hoc-luot-song", "surf-tour-co-huong-dan", "thue-van-luot-song"),
    THRILL("thrill", "Thử cảm giác mạnh", "Seek a thrill",
            "cano-du-bay", "mo-to-nuoc-jetski", "truot-phao-chuoi", "surf-tour-co-huong-dan"),
    NATURE("nature", "Khám phá thiên nhiên", "Explore nature",
            "lan-ngam-san-ho", "thue-kayak", "cheo-sup-kayak", "cau-ca-bien"),
    TOGETHER("together", "Vui cùng bạn bè", "Have fun with friends",
            "truot-phao-chuoi", "cheo-sup-kayak", "du-thuyen-ngam-hoang-hon", "cau-muc-dem"),
    SCENIC("scenic", "Ngắm cảnh & chụp ảnh", "Take in the views",
            "du-thuyen-ngam-hoang-hon", "cheo-sup-kayak", "cano-du-bay");

    private static final Map<String, TravelInterestTopic> BY_PREFERENCE = Arrays.stream(values())
            .collect(Collectors.toUnmodifiableMap(topic -> "topic:" + topic.id, Function.identity()));

    private final String id;
    private final String nameVi;
    private final String nameEn;
    private final Set<String> categorySlugs;

    TravelInterestTopic(String id, String nameVi, String nameEn, String... categorySlugs) {
        this.id = id;
        this.nameVi = nameVi;
        this.nameEn = nameEn;
        this.categorySlugs = Set.of(categorySlugs);
    }

    public String id() { return id; }
    public String nameVi() { return nameVi; }
    public String nameEn() { return nameEn; }
    public Set<String> categorySlugs() { return categorySlugs; }

    public static TravelInterestTopic forPreference(String preference) {
        return BY_PREFERENCE.get(preference);
    }

    public boolean matches(String categorySlug) {
        return categorySlug != null && categorySlugs.contains(categorySlug);
    }
}
