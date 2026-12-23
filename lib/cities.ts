import type { Lang } from "./i18n";

export interface City { id: string; en: string; fr: string; ar: string; lat: number; lon: number }

/** Order matters: it is the order of the locations in the single Open-Meteo request (see lib/weather.ts). */
export const CITIES: City[] = [
  { id: "casablanca", en: "Casablanca", fr: "Casablanca", ar: "الدار البيضاء", lat: 33.5731, lon: -7.5898 },
  { id: "rabat", en: "Rabat", fr: "Rabat", ar: "الرباط", lat: 34.0209, lon: -6.8416 },
  { id: "tangier", en: "Tangier", fr: "Tanger", ar: "طنجة", lat: 35.7595, lon: -5.834 },
  { id: "marrakech", en: "Marrakech", fr: "Marrakech", ar: "مراكش", lat: 31.6295, lon: -7.9811 },
  { id: "agadir", en: "Agadir", fr: "Agadir", ar: "أكادير", lat: 30.4278, lon: -9.5981 },
  { id: "fez", en: "Fes", fr: "Fès", ar: "فاس", lat: 34.0331, lon: -5.0003 },
  { id: "meknes", en: "Meknes", fr: "Meknès", ar: "مكناس", lat: 33.8935, lon: -5.5473 },
  { id: "oujda", en: "Oujda", fr: "Oujda", ar: "وجدة", lat: 34.6867, lon: -1.9114 },
  { id: "tetouan", en: "Tetouan", fr: "Tétouan", ar: "تطوان", lat: 35.5785, lon: -5.3684 },
  { id: "ifrane", en: "Ifrane", fr: "Ifrane", ar: "إفران", lat: 33.5228, lon: -5.1106 },
  { id: "ouarzazate", en: "Ouarzazate", fr: "Ouarzazate", ar: "ورزازات", lat: 30.9189, lon: -6.8934 },
  { id: "beni-mellal", en: "Beni Mellal", fr: "Béni Mellal", ar: "بني ملال", lat: 32.3373, lon: -6.3498 },
  { id: "laayoune", en: "Laayoune", fr: "Laâyoune", ar: "العيون", lat: 27.1253, lon: -13.1625 },
  { id: "dakhla", en: "Dakhla", fr: "Dakhla", ar: "الداخلة", lat: 23.6848, lon: -15.9579 },
  { id: "errachidia", en: "Errachidia", fr: "Errachidia", ar: "الرشيدية", lat: 31.9314, lon: -4.4244 },
  { id: "safi", en: "Safi", fr: "Safi", ar: "آسفي", lat: 32.2994, lon: -9.2372 },
  { id: "kenitra", en: "Kenitra", fr: "Kénitra", ar: "القنيطرة", lat: 34.261, lon: -6.5802 },
  { id: "nador", en: "Nador", fr: "Nador", ar: "الناظور", lat: 35.174, lon: -2.9287 },
  { id: "zagora", en: "Zagora", fr: "Zagora", ar: "زاكورة", lat: 30.3324, lon: -5.8384 },
  { id: "essaouira", en: "Essaouira", fr: "Essaouira", ar: "الصويرة", lat: 31.5085, lon: -9.7595 },
  { id: "taroudant", en: "Taroudant", fr: "Taroudant", ar: "تارودانت", lat: 30.4703, lon: -8.877 },
  // North
  { id: "asilah", en: "Asilah", fr: "Asilah", ar: "أصيلة", lat: 35.4652, lon: -6.0342 },
  { id: "larache", en: "Larache", fr: "Larache", ar: "العرائش", lat: 35.1932, lon: -6.1557 },
  { id: "chefchaouen", en: "Chefchaouen", fr: "Chefchaouen", ar: "شفشاون", lat: 35.1688, lon: -5.2636 },
  { id: "ouazzane", en: "Ouazzane", fr: "Ouezzane", ar: "وزان", lat: 34.7958, lon: -5.5785 },
  { id: "ksar-el-kebir", en: "Ksar El Kebir", fr: "Ksar El Kébir", ar: "القصر الكبير", lat: 35.0004, lon: -5.9038 },
  { id: "fnideq", en: "Fnideq", fr: "Fnideq", ar: "الفنيدق", lat: 35.8425, lon: -5.3592 },
  { id: "martil", en: "Martil", fr: "Martil", ar: "مرتيل", lat: 35.6166, lon: -5.2752 },
  // Rif
  { id: "al-hoceima", en: "Al Hoceima", fr: "Al Hoceïma", ar: "الحسيمة", lat: 35.2516, lon: -3.9372 },
  { id: "issaguen", en: "Issaguen", fr: "Issaguen", ar: "إساكن", lat: 34.9188, lon: -4.5689 },
  { id: "taounate", en: "Taounate", fr: "Taounate", ar: "تاونات", lat: 34.5366, lon: -4.6401 },
  { id: "taza", en: "Taza", fr: "Taza", ar: "تازة", lat: 34.2100, lon: -4.0100 },
  // Atlantic coast
  { id: "mohammedia", en: "Mohammedia", fr: "Mohammedia", ar: "المحمدية", lat: 33.6861, lon: -7.3830 },
  { id: "el-jadida", en: "El Jadida", fr: "El Jadida", ar: "الجديدة", lat: 33.2568, lon: -8.5088 },
  { id: "azemmour", en: "Azemmour", fr: "Azemmour", ar: "أزمور", lat: 33.2895, lon: -8.3425 },
  { id: "tiznit", en: "Tiznit", fr: "Tiznit", ar: "تيزنيت", lat: 29.6974, lon: -9.7316 },
  { id: "sidi-ifni", en: "Sidi Ifni", fr: "Sidi Ifni", ar: "سيدي إفني", lat: 29.3798, lon: -10.1730 },
  { id: "tan-tan", en: "Tan-Tan", fr: "Tan-Tan", ar: "طانطان", lat: 28.4380, lon: -11.1032 },
  { id: "tarfaya", en: "Tarfaya", fr: "Tarfaya", ar: "طرفاية", lat: 27.9392, lon: -12.9260 },
  // Mediterranean / east (Oriental)
  { id: "berkane", en: "Berkane", fr: "Berkane", ar: "بركان", lat: 34.9200, lon: -2.3200 },
  { id: "saidia", en: "Saidia", fr: "Saïdia", ar: "السعيدية", lat: 35.0819, lon: -2.2290 },
  { id: "taourirt", en: "Taourirt", fr: "Taourirt", ar: "تاوريرت", lat: 34.4073, lon: -2.8973 },
  { id: "guercif", en: "Guercif", fr: "Guercif", ar: "جرسيف", lat: 34.2257, lon: -3.3536 },
  { id: "bouarfa", en: "Bouarfa", fr: "Bouarfa", ar: "بوعرفة", lat: 32.5338, lon: -1.9621 },
  { id: "figuig", en: "Figuig", fr: "Figuig", ar: "فجيج", lat: 32.1089, lon: -1.2286 },
  // Saiss / central plains
  { id: "sefrou", en: "Sefrou", fr: "Sefrou", ar: "صفرو", lat: 33.8319, lon: -4.8280 },
  { id: "el-hajeb", en: "El Hajeb", fr: "El Hajeb", ar: "الحاجب", lat: 33.6879, lon: -5.3710 },
  { id: "midelt", en: "Midelt", fr: "Midelt", ar: "ميدلت", lat: 32.6852, lon: -4.7451 },
  { id: "khouribga", en: "Khouribga", fr: "Khouribga", ar: "خريبكة", lat: 32.8811, lon: -6.9063 },
  { id: "settat", en: "Settat", fr: "Settat", ar: "سطات", lat: 33.0010, lon: -7.6166 },
  { id: "khemisset", en: "Khemisset", fr: "Khémisset", ar: "الخميسات", lat: 33.8240, lon: -6.0663 },
  { id: "sidi-kacem", en: "Sidi Kacem", fr: "Sidi Kacem", ar: "سيدي قاسم", lat: 34.2215, lon: -5.7077 },
  { id: "souk-el-arbaa", en: "Souk El Arbaa", fr: "Souk El Arbaa", ar: "سوق الأربعاء", lat: 34.6847, lon: -6.0034 },
  // Middle Atlas
  { id: "azrou", en: "Azrou", fr: "Azrou", ar: "أزرو", lat: 33.4344, lon: -5.2213 },
  { id: "timahdite", en: "Timahdite", fr: "Timahdite", ar: "تيمحضيت", lat: 33.2365, lon: -5.0595 },
  { id: "boulemane", en: "Boulemane", fr: "Boulemane", ar: "بولمان", lat: 33.3638, lon: -4.7290 },
  // High Atlas
  { id: "azilal", en: "Azilal", fr: "Azilal", ar: "أزيلال", lat: 31.9616, lon: -6.5711 },
  { id: "bin-el-ouidane", en: "Bin El Ouidane", fr: "Bin El Ouidane", ar: "بين الويدان", lat: 32.1300, lon: -6.4600 },
  { id: "imilchil", en: "Imilchil", fr: "Imilchil", ar: "إملشيل", lat: 32.1531, lon: -5.6245 },
  { id: "tinghir", en: "Tinghir", fr: "Tinghir", ar: "تنغير", lat: 31.5147, lon: -5.5328 },
  { id: "boumalne-dades", en: "Boumalne Dades", fr: "Boumalne Dadès", ar: "بومالن دادس", lat: 31.3799, lon: -5.9882 },
  { id: "ait-benhaddou", en: "Ait Benhaddou", fr: "Aït-Ben-Haddou", ar: "آيت بن حدو", lat: 31.0469, lon: -7.1291 },
  { id: "imlil", en: "Imlil", fr: "Imlil", ar: "إمليل", lat: 31.1272, lon: -7.9189 },
  // Anti-Atlas / Souss
  { id: "tafraoute", en: "Tafraoute", fr: "Tafraoute", ar: "تافراوت", lat: 29.7245, lon: -8.9747 },
  { id: "inezgane", en: "Inezgane", fr: "Inezgane", ar: "إنزكان", lat: 30.3554, lon: -9.5364 },
  { id: "ouled-teima", en: "Ouled Teima", fr: "Ouled Teïma", ar: "أولاد تايمة", lat: 30.3947, lon: -9.2090 },
  { id: "tata", en: "Tata", fr: "Tata", ar: "طاطا", lat: 29.7441, lon: -7.9730 },
  { id: "foum-zguid", en: "Foum Zguid", fr: "Foum Zguid", ar: "فم زكيد", lat: 30.0879, lon: -6.8712 },
  // Draa / Tafilalet
  { id: "mhamid-el-ghizlane", en: "M'Hamid El Ghizlane", fr: "M'Hamid El Ghizlane", ar: "امحاميد الغزلان", lat: 29.8200, lon: -5.7200 },
  { id: "nkob", en: "Nkob", fr: "Nkob", ar: "النقوب", lat: 30.8706, lon: -5.8625 },
  { id: "merzouga", en: "Merzouga", fr: "Merzouga", ar: "مرزوكة", lat: 31.0992, lon: -4.0117 },
  { id: "rich", en: "Rich", fr: "Rich", ar: "الريش", lat: 32.2564, lon: -4.5015 },
  // Sahara
  { id: "guelmim", en: "Guelmim", fr: "Guelmim", ar: "كلميم", lat: 28.9870, lon: -10.0574 },
  { id: "smara", en: "Smara", fr: "Smara", ar: "السمارة", lat: 26.7384, lon: -11.6719 },
  { id: "boujdour", en: "Boujdour", fr: "Boujdour", ar: "بوجدور", lat: 26.1307, lon: -14.4851 },
  { id: "bir-gandouz", en: "Bir Gandouz", fr: "Bir Gandouz", ar: "بئر كندوز", lat: 21.6157, lon: -16.4687 },
];

export const cityName = (c: City, lang: Lang): string => c[lang];
