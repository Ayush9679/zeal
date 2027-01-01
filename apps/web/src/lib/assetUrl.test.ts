import { describe, expect, it } from 'vitest';
import { assetUrl } from './assetUrl';

describe('assetUrl', () => {
  it('resolves legacy event, hero, and logo paths to optimized assets', () => {
    expect(assetUrl('/assets/poster-tech.png')).toBe('/assets/poster-tech.webp');
    expect(assetUrl('/assets/hero-stage.png')).toBe('/assets/hero-stage.webp');
    expect(assetUrl('/assets/mangalmay-logo.png')).toBe('/assets/mangalmay-logo.webp');
    expect(assetUrl('https://cdn.example.test/assets/cook.jpeg?size=large')).toBe('https://cdn.example.test/assets/cook.webp?size=large');
  });

  it('leaves unknown and lossless QR asset paths unchanged', () => {
    expect(assetUrl('/assets/phonepe-qr.png')).toBe('/assets/phonepe-qr.png');
    expect(assetUrl('/uploads/receipt.png')).toBe('/uploads/receipt.png');
    expect(assetUrl(undefined)).toBe('');
  });
});
