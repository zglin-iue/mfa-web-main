// Country coordinates (ISO3 -> {lat, lng, name, nameZh, continent})
const COUNTRY_COORDS = {
  ABW: { lat: 12.5174, lng: -69.972795, name: 'Aruba', nameZh: '阿鲁巴', continent: 'cont-na' },
  AIA: { lat: 18.242979, lng: -63.026361, name: 'Anguilla', nameZh: '安圭拉', continent: 'cont-na' },
  ASM: { lat: -14.32671, lng: -170.747153, name: 'American Samoa', nameZh: '美属萨摩亚', continent: 'cont-oc' },
  ATF: { lat: -49.303721, lng: 69.122136, name: 'French Southern Territories', nameZh: '法属南部领地', continent: 'cont-af' },
  BES: { lat: 12.1784, lng: -68.2385, name: 'Bonaire', nameZh: '博奈尔', continent: 'cont-na' },
  BMU: { lat: 32.296592, lng: -64.763573, name: 'Bermuda', nameZh: '百慕大', continent: 'cont-na' },
  CHN: { lat: 32.498178, lng: 106.337289, name: 'China', nameZh: '中国', continent: 'cont-as' },
  COK: { lat: -21.215993, lng: -159.785675, name: 'Cook Islands', nameZh: '库克群岛', continent: 'cont-oc' },
  CUW: { lat: 12.145039, lng: -68.920578, name: 'Curacao', nameZh: '库拉索', continent: 'cont-na' },
  CYM: { lat: 19.319862, lng: -81.24055, name: 'Cayman Islands', nameZh: '开曼群岛', continent: 'cont-na' },
  EUA: { lat: 35.0, lng: 33.0, name: 'Eurasia', nameZh: '欧亚', continent: 'cont-as' },
  FRO: { lat: 62.185604, lng: -7.058429, name: 'Faroe Islands', nameZh: '法罗群岛', continent: 'cont-eu' },
  GIB: { lat: 36.129426, lng: -5.3467, name: 'Gibraltar', nameZh: '直布罗陀', continent: 'cont-eu' },
  GRL: { lat: 74.319387, lng: -39.335251, name: 'Greenland', nameZh: '格陵兰', continent: 'cont-na' },
  GUM: { lat: 13.354173, lng: 144.703614, name: 'Guam', nameZh: '关岛', continent: 'cont-oc' },
  IND: { lat: 22.686852, lng: 79.358105, name: 'India', nameZh: '印度', continent: 'cont-as' },
  JPN: { lat: 36.142538, lng: 138.44217, name: 'Japan', nameZh: '日本', continent: 'cont-as' },
  MEA: { lat: 24.0, lng: 45.0, name: 'Middle East', nameZh: '中东', continent: 'cont-as' },
  MSR: { lat: 16.73717, lng: -62.188252, name: 'Montserrat', nameZh: '蒙特塞拉特', continent: 'cont-na' },
  MYT: { lat: -12.8434, lng: 45.1679, name: 'Mayotte', nameZh: '马约特', continent: 'cont-af' },
  NCL: { lat: -21.064697, lng: 165.084004, name: 'New Caledonia', nameZh: '新喀里多尼亚', continent: 'cont-oc' },
  NFK: { lat: -29.033042, lng: 167.954531, name: 'Norfolk Island', nameZh: '诺福克岛', continent: 'cont-oc' },
  PYF: { lat: -17.628081, lng: -149.46157, name: 'French Polynesia', nameZh: '法属波利尼西亚', continent: 'cont-oc' },
  ROA: { lat: -1.0, lng: 20.0, name: 'Rest of Africa', nameZh: '非洲其他地区', continent: 'cont-af' },
  ROW: { lat: 0.0, lng: 0.0, name: 'Rest of World', nameZh: '世界其他地区', continent: '' },
  SHN: { lat: -15.950487, lng: -5.71262, name: 'Saint Helena', nameZh: '圣赫勒拿', continent: 'cont-af' },
  SPM: { lat: 47.040344, lng: -56.332352, name: 'Saint Pierre and Miquelon', nameZh: '圣皮埃尔和密克隆', continent: 'cont-na' },
  SXM: { lat: 18.04088, lng: -63.070133, name: 'Sint Maarten', nameZh: '荷属圣马丁', continent: 'cont-na' },
  TCA: { lat: 21.81663, lng: -71.752704, name: 'Turks and Caicos', nameZh: '特克斯和凯科斯群岛', continent: 'cont-na' },
  TKL: { lat: -9.0, lng: -172.0, name: 'Tokelau', nameZh: '托克劳', continent: 'cont-oc' },
  UMI: { lat: 19.285663, lng: 166.644535, name: 'US Minor Outlying Islands', nameZh: '美国本土外小岛屿', continent: 'cont-oc' },
  USA: { lat: 39.538479, lng: -97.482602, name: 'United States', nameZh: '美国', continent: 'cont-na' },
  VGB: { lat: 18.426606, lng: -64.63661, name: 'British Virgin Islands', nameZh: '英属维尔京群岛', continent: 'cont-na' },
};

let allData = [];
let allCountries = [];

export async function fetchData() {
  const response = await fetch('/data/al-carbon-emissions.json');
  if (!response.ok) {
    throw new Error(`HTTP ${response.status}: Failed to fetch data`);
  }
  const json = await response.json();
  allData = json.table1_prod_cons_year || [];
  const tradeData = json.table2_trade_year || [];

  // Build trade lookup: "code|year" -> { exports, imports }
  const tradeLookup = new Map();
  for (const item of tradeData) {
    tradeLookup.set(`${item.location_code}|${item.year}`, {
      exports: item.embodied_exports_kgco2e,
      imports: item.embodied_imports_kgco2e,
    });
  }

  const countryMap = new Map();
  for (const item of allData) {
    const code = item.location_code;
    if (!countryMap.has(code)) {
      const coord = COUNTRY_COORDS[code] || { lat: 0, lng: 0, name: code, nameZh: code, continent: '' };
      countryMap.set(code, {
        code,
        name: coord.name,
        nameZh: coord.nameZh,
        lat: coord.lat,
        lng: coord.lng,
        continent: coord.continent || '',
        years: [],
      });
    }
    const trade = tradeLookup.get(`${code}|${item.year}`) || {};
    countryMap.get(code).years.push({
      year: item.year,
      production: item.production_based_emissions_kgco2e,
      consumption: item.consumption_based_emissions_kgco2e,
      exports: trade.exports ?? null,
      imports: trade.imports ?? null,
    });
  }

  for (const c of countryMap.values()) {
    c.years.sort((a, b) => a.year - b.year);
  }

  allCountries = Array.from(countryMap.values());
  allCountries.sort((a, b) => a.nameZh.localeCompare(b.nameZh, 'zh'));

  return { countries: allCountries, data: allData };
}

export function getAllCountries() {
  return allCountries;
}

export function filterCountries(query, codeFilter, continentFilter) {
  let result = allCountries;

  if (codeFilter) {
    result = result.filter((c) => c.code === codeFilter);
  }

  if (continentFilter) {
    result = result.filter((c) => c.continent === continentFilter);
  }

  if (query) {
    const q = query.toLowerCase();
    result = result.filter(
      (c) =>
        c.name.toLowerCase().includes(q) ||
        c.nameZh.toLowerCase().includes(q) ||
        c.code.toLowerCase().includes(q)
    );
  }

  return result;
}

export function getCountryByCode(code) {
  return allCountries.find((c) => c.code === code) || null;
}

export function getCountryYears(code) {
  const c = getCountryByCode(code);
  return c ? c.years : [];
}

export function formatEmission(value) {
  if (value === null || value === undefined || isNaN(value)) return '-';
  // 贸易地图统一单位：kg → ton，然后中文大数 + 吨
  const ton = value / 1000;
  const abs = Math.abs(ton);
  if (abs >= 1e12) return `${(ton / 1e12).toFixed(1)}万亿吨`;
  if (abs >= 1e8) return `${(ton / 1e8).toFixed(1)}亿吨`;
  if (abs >= 1e4) return `${(ton / 1e4).toFixed(1)}万吨`;
  return `${ton.toFixed(1)}吨`;
}
