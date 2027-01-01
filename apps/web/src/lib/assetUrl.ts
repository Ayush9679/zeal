const optimizedAssetNames = new Set([
  'admad', 'beat-boxing', 'business', 'caselet', 'clip-clash', 'coding', 'cook',
  'corporate', 'dance', 'danceing', 'deal-quest', 'ecodebate', 'ecofashion',
  'face-paint', 'fashion', 'hero-stage', 'inno-quest', 'nail-art', 'paper-peaks',
  'phonepe', 'poster-tech', 'pubg', 'quiz-competition', 'raga', 'rangoli',
  'robo-race', 'stand-up', 'tshirt', 'turbo-ai', 'wordmark', 'mangalmay-logo',
]);

/** Resolve legacy database and seed paths to their optimized public asset. */
export function assetUrl(path: string | null | undefined): string {
  if (!path) return '';
  const match = path.match(/^(.*\/)?([^/?#]+)\.(?:png|jpe?g)(\?[^#]*)?(#.*)?$/i);
  if (!match || !optimizedAssetNames.has(match[2].toLowerCase())) return path;
  return `${match[1] ?? ''}${match[2]}.webp${match[3] ?? ''}${match[4] ?? ''}`;
}
