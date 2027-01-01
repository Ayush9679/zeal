import { apiRequest } from '../../lib/api';
import { colleges, normalizeCollegeName, OTHER_COLLEGE_ID } from './colleges';

let catalogue: { id: string; name: string }[] | undefined;
export async function loadCollegeCatalogue() {
  if (import.meta.env.TEST) return colleges.filter(college => college.id !== OTHER_COLLEGE_ID);
  catalogue ??= await apiRequest<{ id: string; name: string }[]>('/api/colleges');
  return catalogue;
}
export async function resolveCollegeId(selectedId: string) {
  const name = colleges.find((college) => college.id === selectedId)?.name;
  const rows = await loadCollegeCatalogue();
  const match = name
    ? rows.find((college) => normalizeCollegeName(college.name) === normalizeCollegeName(name))
    : rows.find((college) => college.id === selectedId);
  if (!match) throw new Error('This college is not available in the registration catalogue');
  return match.id;
}
