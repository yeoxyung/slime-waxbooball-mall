import cloudMilkSlimeImg from './images/cloud_milk_slime_1794929415059.webp';
import customDiySetImg from './images/custom_diy_set_flatlay_1795085887790.webp';
import heroNaturalStudioImg from './images/hero_slime_clean_1796279564634.webp';
import mintWakppuBallImg from './images/mint_wakppu_ball_1794929415440.webp';
import pastelWakppuPairImg from './images/pastel_wakppu_pair_1794930520433.webp';
import peachSugarCrunchImg from './images/peach_sugar_crunch_1794929414699.webp';
import sceneCozyDeskImg from './images/wakppu_desk_natural_1796281869973.webp';
import slimeButterPeachImg from './images/slime_butter_topview_1796281867689.webp';
import slimeClearCrystalImg from './images/slime_clear_topview_1796281866544.webp';
import slimeWakppuSetImg from './images/slime_wakppu_set_flatlay_1794930518962.webp';
import strawberryTwotoneWakppuImg from './images/strawberry_twotone_wakppu_1795076729300.webp';

export const PRODUCT_IMAGES = {
  slimeClear: slimeClearCrystalImg,
  slimeButter: slimeButterPeachImg,
  slimeCloud: cloudMilkSlimeImg,
  slimePeachCrunch: peachSugarCrunchImg,
  wakppuPastel: pastelWakppuPairImg,
  wakppuStrawberry: strawberryTwotoneWakppuImg,
  wakppuMint: mintWakppuBallImg,
  setBest: slimeWakppuSetImg,
  setCustomDiy: customDiySetImg,
  heroStudio: heroNaturalStudioImg,
  sceneCozyDesk: sceneCozyDeskImg,
} as const;

const LEGACY_PATH_MAP: Record<string, string> = {
  '/src/assets/images/slime_clear_crystal_1794925063233.jpg': slimeClearCrystalImg,
  '/src/assets/images/slime_butter_peach_1794922576330.jpg': slimeButterPeachImg,
  '/src/assets/images/cloud_milk_slime_1794929415059.jpg': cloudMilkSlimeImg,
  '/src/assets/images/peach_sugar_crunch_1794929414699.jpg': peachSugarCrunchImg,
  '/src/assets/images/pastel_wakppu_pair_1794930520433.jpg': pastelWakppuPairImg,
  '/src/assets/images/strawberry_twotone_wakppu_1795076729300.jpg': strawberryTwotoneWakppuImg,
  '/src/assets/images/mint_wakppu_ball_1794929415440.jpg': mintWakppuBallImg,
  '/src/assets/images/slime_wakppu_set_flatlay_1794930518962.jpg': slimeWakppuSetImg,
  '/src/assets/images/custom_diy_set_flatlay_1795085887790.jpg': customDiySetImg,
  '/src/assets/images/hero_natural_slime_studio_1795075843865.jpg': heroNaturalStudioImg,
  '/src/assets/images/scene_cozy_desk_clean_1794932444785.jpg': sceneCozyDeskImg,
  '/src/assets/images/guide_care_safety_clean_1794931247842.jpg': slimeClearCrystalImg,
  '/src/assets/images/slime_clear_crystal_1794925063233.webp': slimeClearCrystalImg,
  '/src/assets/images/slime_butter_peach_1794922576330.webp': slimeButterPeachImg,
  '/src/assets/images/hero_natural_slime_studio_1795075843865.webp': heroNaturalStudioImg,
  '/src/assets/images/scene_cozy_desk_clean_1794932444785.webp': sceneCozyDeskImg,
  '/src/assets/images/guide_care_safety_clean_1794931247842.webp': slimeClearCrystalImg,
};

export function withBaseUrl(path: string): string {
  const base = import.meta.env.BASE_URL || '/';
  const normalizedBase = base.endsWith('/') ? base : `${base}/`;
  if (path.startsWith(normalizedBase)) return path;
  return `${normalizedBase}${path.replace(/^\/+/, '')}`;
}

export function resolveSafeImageSrc(src?: string | null): string {
  if (!src || typeof src !== 'string') return '';
  const trimmed = src.trim();
  if (!trimmed) return '';
  if (LEGACY_PATH_MAP[trimmed]) return LEGACY_PATH_MAP[trimmed];
  if (trimmed.startsWith('/') && !trimmed.startsWith('//')) {
    return withBaseUrl(trimmed);
  }
  return trimmed;
}
