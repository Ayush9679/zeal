export const MANGALMAY_COLLEGE_NAME = 'Mangalmay Group of Institutions';
export const OFFICIAL_COLLEGE_NAMES = [
  'Accurate Group of Institutions',
  'Amity University',
  'Bennett University',
  'BIMTECH',
  'DTC',
  'Dronacharya',
  'Galgotia College of Engineering',
  'Galgotia University',
  'GL Bajaj',
  'GNIOT',
  'GN Group',
  'Gautam Buddh University',
  'HIMT',
  'IEC',
  'IIMT',
  'Innovative Institute',
  'Ishan Institute of Management & Technology',
  'ITS Engineering College',
  'KCC',
  'NIET',
  'Llyod',
  'Rameesh College',
  'Sharda University',
  'Shiv Nadar University',
  'United College',
  'Vshweshwarya',
  'ABESEC',
  'ABESIT',
  'Adhunik Institute',
  'Ajay Kumar Garg',
  'Babu Banarsi Das',
  'Bhagwati Institute',
  'Christ',
  'Hi Tech Institute',
  'HLM',
  'HRIET',
  'IMS Engineeing College',
  'IMS, Lal Kuan',
  'IMT Ghaziabad',
  'Indraprasth Engineeing College',
  'INMANTECH',
  'IPEM Ghaziabad',
  'ITS Mohan Nagar',
  'Jaipuria Ghaziabad',
  'KIET School of Management',
  'KEC',
  'RD Engineering College',
  'RKGIT',
  'RKGITW',
  'Santosh University',
  'Sanskar Education Group',
  'SRM University',
  'Sunder Deep University',
] as const;

export const OTHER_COLLEGE_ID = 'others';
const names = [MANGALMAY_COLLEGE_NAME, ...OFFICIAL_COLLEGE_NAMES, 'Others'];

export const MANGALMAY_COLLEGE_ID = 'mangalmay-group-of-institutions';
export const colleges = names.map((name) => ({
  id: name
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, ''),
  name,
}));
export const collegeName = (id: string) =>
  colleges.find((college) => college.id === id)?.name ?? id;

export function normalizeCollegeName(name: string) {
  return name.trim().toLocaleLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
}

export function orderCollegeCatalogue(rows: { id: string; name: string }[]) {
  const mangalmay = rows.find(row => normalizeCollegeName(row.name) === normalizeCollegeName(MANGALMAY_COLLEGE_NAME));
  const external = rows.filter(row => normalizeCollegeName(row.name) !== 'others' && row !== mangalmay).sort((a, b) => a.name.localeCompare(b.name));
  return [...(mangalmay ? [mangalmay] : []), ...external];
}
