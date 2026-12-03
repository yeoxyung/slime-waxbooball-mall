import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, type User } from 'firebase/auth';
import {
  AlertTriangle,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Clock,
  Copy,
  CreditCard,
  Droplets,
  Gift,
  Heart,
  Lock,
  LogIn,
  LogOut,
  MapPin,
  Minus,
  Package,
  Pencil,
  PenLine,
  Plus,
  Receipt,
  RotateCcw,
  ShieldCheck,
  ShoppingBag,
  Snowflake,
  Sparkles,
  Sun,
  Trash2,
  Truck,
  User as UserIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import {
  advanceGuestOrderDeliveryInFirestore,
  advanceOrderDeliveryInFirestore,
  auth,
  completeMemberCheckoutProfileUpdate,
  completeMemberRegistrationInFirestore,
  createGuestOrderInFirestore,
  createOrderInFirestore,
  createReviewInFirestore,
  deleteReviewInFirestore,
  ensureUserProfile,
  fetchGuestOrdersByLookup,
  isEmbeddedInAppBrowser,
  reauthenticateWithGoogle,
  saveUserWishlistInFirestore,
  signInWithGoogle,
  signOutShopper,
  subscribePublicReviews,
  subscribeUserOrders,
  subscribeUserWishlist,
  updateReviewInFirestore,
  updateUserProfileDetails,
  WELCOME_SIGNUP_POINTS,
  type DeliveryStatusType,
  type UserProfileRecord,
} from './firebase';
import { PRODUCT_IMAGES } from './assets/images';
import { SafeImage } from './components/SafeImage';

type ProductCategory = 'all' | 'slime' | 'wakppu' | 'set';

interface ProductGalleryImage {
  src: string;
  caption: string;
}

interface Product {
  id: string;
  category: 'slime' | 'wakppu' | 'set';
  categoryLabel: string;
  name: string;
  spec: string;
  scent: string;
  textureLevel: string;
  description: string;
  volume: string;
  baseType: string;
  stickiness: string;
  soundProfile: string;
  detailHeadline: string;
  detailStory: string;
  detailPoints: string[];
  careNotes: string[];
  gallery: ProductGalleryImage[];
  price: number;
  originalPrice?: number;
  discountRate?: string;
  shopTitle: string;
  circleImageClass: string;
  image: string;
  fallbackGradient: string;
}

interface CartItem {
  product: Product;
  quantity: number;
}

type PaymentMethod = '신용/체크카드' | '카카오페이' | '네이버페이' | '토스페이';

interface OrderItemSnapshot {
  productId: string;
  name: string;
  image: string;
  unitPrice: number;
  originalUnitPrice?: number;
  discountRate?: string;
  quantity: number;
}

interface OrderRecord {
  id: string;
  orderNo: string;
  trackingNo: string;
  createdAt: number;
  boostSeconds?: number;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod: PaymentMethod;
  items: OrderItemSnapshot[];
  subtotal: number;
  shippingFee: number;
  total: number;
  usedPoints?: number;
  earnedPoints?: number;
  deliveryMemo?: string;
}

const PAYMENT_METHODS: PaymentMethod[] = [
  '신용/체크카드',
  '카카오페이',
  '네이버페이',
  '토스페이',
];

const DELIVERY_STAGES = [
  {
    id: 'paid',
    title: '결제 완료',
    description: '결제가 승인되어 주문서가 작업실에 접수되었습니다.',
    location: '말랑상점 주문센터',
    actionLabel: '접수',
    thresholdSec: 0,
  },
  {
    id: 'crafting',
    title: '수제 제작 및 검수',
    description: '주문하신 슬라임 농도와 왁뿌볼 상태를 꼼꼼히 확인 중이에요.',
    location: '서울 마포 작업실',
    actionLabel: '검수',
    thresholdSec: 5,
  },
  {
    id: 'packed',
    title: '완충 포장 · 택배 출고',
    description: '이중 실링 용기와 에어캡으로 포장을 마치고 택배사에 인계했어요.',
    location: '마포 물류 허브',
    actionLabel: '출고',
    thresholdSec: 11,
  },
  {
    id: 'shipping',
    title: '실시간 배송 중',
    description: '담당 배송 기사님이 고객님 배송지 인근으로 이동하고 있어요.',
    location: '배송지 관할 지역 캠프',
    actionLabel: '이동',
    thresholdSec: 18,
  },
  {
    id: 'delivered',
    title: '배달 완료',
    description: '요청하신 배송지 문 앞에 안전하게 전달되었습니다.',
    location: '배송지 도착 완료',
    actionLabel: '도착',
    thresholdSec: 26,
  },
] as const;

function formatEstimatedDeliveryRange(createdAt: number): string {
  const minDate = new Date(createdAt + 2 * 24 * 60 * 60 * 1000);
  const maxDate = new Date(createdAt + 3 * 24 * 60 * 60 * 1000);
  const fmt = (d: Date) => `${d.getMonth() + 1}월 ${d.getDate()}일`;
  return `${fmt(minDate)} ~ ${fmt(maxDate)}`;
}

function formatDeliveryStepSchedule(
  createdAt: number,
  stepId: (typeof DELIVERY_STAGES)[number]['id'],
  actionLabel: string,
  isReached: boolean
): string {
  const orderDate = new Date(createdAt);
  let target = new Date(createdAt);

  if (stepId === 'crafting') {
    target = new Date(createdAt + 40 * 60 * 1000);
  } else if (stepId === 'packed') {
    target = new Date(createdAt + 1 * 24 * 60 * 60 * 1000);
    target.setHours(14, 30, 0, 0);
  } else if (stepId === 'shipping') {
    target = new Date(createdAt + 2 * 24 * 60 * 60 * 1000);
    target.setHours(9, 20, 0, 0);
  } else if (stepId === 'delivered') {
    const extraDays = orderDate.getHours() >= 14 ? 3 : 2;
    target = new Date(createdAt + extraDays * 24 * 60 * 60 * 1000);
    target.setHours(extraDays === 3 ? 11 : 16, extraDays === 3 ? 20 : 10, 0, 0);
  }

  const pad = (n: number) => String(n).padStart(2, '0');
  const datePart = `${pad(target.getMonth() + 1)}.${pad(target.getDate())}`;
  const timePart = `${pad(target.getHours())}:${pad(target.getMinutes())}`;
  return isReached
    ? `${datePart} ${timePart} ${actionLabel}`
    : `${datePart} ${timePart} ${actionLabel} 예정`;
}

const ORDERS_STORAGE_KEY = 'mellow_play_orders_v1';

interface MoodOption {
  id: string;
  label: string;
  headline: string;
  detail: string;
  recommendedLabel: string;
  recommendedCategory: ProductCategory;
}


const PRODUCTS: Product[] = [
  {
    id: 'clear-slime',
    category: 'slime',
    categoryLabel: '클리어 슬라임',
    name: '클리어 슬라임',
    spec: '150ml · 고투명 크리스탈 베이스',
    scent: '산뜻한 화이트 피치 향',
    textureLevel: '맑고 탱글한 바삭함',
    description:
      '유리알처럼 투명하게 빛나는 맑은 베이스에 기포를 터뜨릴 때마다 경쾌한 소리가 납니다.',
    volume: '150ml (이중 실링 전용 용기)',
    baseType: '고투명 크리스탈 수제 클리어 베이스',
    stickiness: '쫀쫀하고 탄탄한 텐션 · 손 묻음 적음',
    soundProfile: '또렷하게 톡톡 터지는 경쾌한 기포 사운드',
    detailHeadline: '유리알처럼 투명한 시각적 청량감과 경쾌한 기포 사운드',
    detailStory:
      '기포를 충분히 숙성시켜 맑은 투명도를 살려낸 수제 클리어 슬라임입니다. 손으로 접어 공기를 가두고 천천히 누르면 톡톡 터지는 경쾌한 리듬감이 살아나며, 하루 이틀 실온에 두면 다시 맑게 돌아옵니다.',
    detailPoints: [
      '불순물 없이 투명하게 빛나는 고투명 수제 클리어 퀄리티',
      '스트레스를 날려주는 시원하고 또렷한 기포 파열음',
      '달콤하고 상큼한 화이트 피치 향으로 기분 전환',
    ],
    careNotes: [
      '투명한 클리어 특성상 사용 전 손 세척을 꼭 권장하며 핸드크림 사용 직후에는 피해 주세요.',
      '격렬한 플레이 후 하얗게 올라온 기포는 1~2일 뚜껑을 닫아 두면 다시 투명해집니다.',
      '여름철이나 따뜻한 실내에서 묽어졌다면 전용 액티베이터로 쫀쫀하게 맞춰 주세요.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.slimeClear,
        caption: '맑은 유리알 크리스탈 텍스처',
      },
    ],
    price: 7900,
    shopTitle: '클리어 슬라임 150ml',
    circleImageClass: 'object-center scale-[1.45] group-hover:scale-[1.52]',
    image: PRODUCT_IMAGES.slimeClear,
    fallbackGradient: 'from-[#FFF9EB] via-[#F7E6A1] to-[#F6C6AD]',
  },
  {
    id: 'butter-slime',
    category: 'slime',
    categoryLabel: '버터 슬라임',
    name: '버터 슬라임',
    spec: '150ml · 소프트 버터 베이스',
    scent: '따뜻한 바닐라 피치 향',
    textureLevel: '포근하고 폭신한 촉감',
    description:
      '휘핑크림처럼 부드럽게 퍼지고, 만질수록 폭신하고 포근하게 감기는 대표 버터 슬라임입니다.',
    volume: '150ml (이중 실링 전용 용기)',
    baseType: '수제 소프트 버터 & 스쿨 베이스 블렌딩',
    stickiness: '초보자 추천 · 손 묻음 거의 없음',
    soundProfile: '크리미하게 뭉쳐지는 잔잔한 기포음',
    detailHeadline: '생크림처럼 폭신하고 부드럽게 퍼지는 시그니처 버터 촉감',
    detailStory:
      '작업실에서 베이스 반죽부터 클레이 배합 비율까지 수제로 정교하게 맞춰 제작합니다. 처음 만지는 순간 손끝에 부드럽게 스며들며, 오래 주물러도 손에 끈적하게 남지 않아 책상이나 침대 옆에서 가볍게 꺼내 만지기 좋습니다.',
    detailPoints: [
      '바닐라와 복숭아를 은은하게 블렌딩한 포근한 향기',
      '손에 힘이 약한 분도 쉽게 늘릴 수 있는 부드러운 점도',
      '시간이 지날수록 더욱 뽀송하고 묵직해지는 크림 텍스처',
    ],
    careNotes: [
      '수령 직후 실내 온도에 따라 약간 단단하거나 묽게 느껴질 수 있습니다.',
      '손에 약간 묻을 경우 동봉된 전용 액티베이터를 1~2방울씩 나눠 섞어 주세요.',
      '사용 전후 흐르는 물에 손을 깨끗이 씻고, 놀이 후에는 뚜껑을 꼭 닫아 서늘한 곳에 보관해 주세요.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.slimeButter,
        caption: '버터 슬라임 대표 텍스처',
      },
    ],
    price: 8900,
    shopTitle: '버터 슬라임 150ml',
    circleImageClass: 'object-center scale-[1.45] group-hover:scale-[1.52]',
    image: PRODUCT_IMAGES.slimeButter,
    fallbackGradient: 'from-[#F7E6A1] via-[#F6C6AD] to-[#FFF9EB]',
  },
  {
    id: 'cloud-milk-slime',
    category: 'slime',
    categoryLabel: '클라우드 슬라임',
    name: '밀크 클라우드 슬라임',
    spec: '150ml · 폭신한 스노우 클라우드 베이스',
    scent: '달콤한 우유 솜사탕 향',
    textureLevel: '포슬포슬 구름 같은 솜털 촉감',
    description:
      '보들보들한 스노우 파우더와 부드러운 크림 베이스를 블렌딩해 구름을 쥔 듯 가볍고 폭신하게 늘어나는 클라우드 슬라임입니다.',
    volume: '150ml (이중 실링 전용 용기)',
    baseType: '수제 스노우 클라우드 & 소프트 클레이 블렌딩',
    stickiness: '손 묻음 거의 없음 · 가루 날림 최소화',
    soundProfile: '사각사각 눈 밟듯 포슬거리는 ASMR 사운드',
    detailHeadline: '구름처럼 폭신하게 부풀어 오르는 포슬포슬 드리즐 텍스처',
    detailStory:
      '천천히 잡아당길수록 공기를 머금으며 풍성하게 부풀어 오르는 말랑상점만의 클라우드 슬라임입니다. 끈적임이 전혀 없고 가루 떨어짐을 최소화해 침대 위나 책상에서도 깔끔하게 만질 수 있습니다.',
    detailPoints: [
      '우유 솜사탕처럼 달콤하고 보송보송한 파우더리 향기',
      '손에 남지 않는 산뜻한 드라이 크림 터치감',
      '별·하트 파스텔 스프링클 토핑이 어우러진 포근한 비주얼',
    ],
    careNotes: [
      '스노우 클라우드 특성상 천천히 부드럽게 늘려 주시면 예쁜 드리즐 결이 살아납니다.',
      '사용 후에는 수분이 날아가지 않도록 뚜껑을 꼭 닫아 서늘한 곳에 보관해 주세요.',
      '손이 건조할 때는 플레이 전 가볍게 손을 씻고 물기를 닦은 뒤 만지시면 더욱 좋습니다.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.slimeCloud,
        caption: '밀크 클라우드 슬라임 텍스처 & 스프링클',
      },
    ],
    price: 9500,
    shopTitle: '밀크 클라우드 슬라임 150ml',
    circleImageClass: 'object-center scale-[1.45] group-hover:scale-[1.52]',
    image: PRODUCT_IMAGES.slimeCloud,
    fallbackGradient: 'from-[#FFF9EB] via-[#F7E6A1] to-[#F6C6AD]',
  },
  {
    id: 'peach-crunch-slime',
    category: 'slime',
    categoryLabel: '크런치 슬라임',
    name: '피치 슈가 크런치',
    spec: '150ml · 피치 글로스 베이스 + 슈가 비즈',
    scent: '상큼한 복숭아 에이드 향',
    textureLevel: '오독오독 바삭한 비즈 촉감',
    description:
      '영롱한 복숭아빛 클리어 베이스에 파스텔 진주·슈가 비즈를 가득 담아 누를 때마다 바삭하고 청량한 소리가 터집니다.',
    volume: '150ml (이중 실링 전용 용기)',
    baseType: '고탄성 크리스탈 클리어 & 파스텔 슈가 비즈',
    stickiness: '탄탄한 홀드감 · 비즈 탈락 최소화',
    soundProfile: '오독오독 경쾌하게 부딪히는 청량 크런치 사운드',
    detailHeadline: '오독오독 손끝을 자극하는 영롱한 복숭아빛 슈가 크런치',
    detailStory:
      '쫀쫀하게 비즈를 감싸 안는 고탄성 수제 클리어 베이스를 사용해 플레이 도중 비즈가 쉽게 흩어지지 않습니다. 손바닥으로 지그시 누를 때마다 맑은 기포와 비즈가 맞부딪히는 시원한 사운드를 즐겨 보세요.',
    detailPoints: [
      '코랄 피치·크림 진주 비즈가 만들어내는 오독오독한 지압감',
      '달콤하고 청량한 복숭아 에이드 향기',
      '비즈 탈락을 줄인 탄탄한 수제 글로스 클리어 베이스',
    ],
    careNotes: [
      '비즈가 많은 크런치 제품이므로 처음에는 천천히 꾹꾹 눌러 손 온도에 적응시켜 주세요.',
      '실내 온도가 높을 때는 동봉된 액티베이터를 1~2방울 넣어 쫀쫀함을 유지해 주세요.',
      '보관 시 비즈가 위로 뜨는 현상은 자연스러운 것이며, 다시 섞으면 금세 어우러집니다.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.slimePeachCrunch,
        caption: '피치 슈가 크런치 비즈 클로즈업',
      },
    ],
    price: 10500,
    shopTitle: '피치 슈가 크런치 150ml',
    circleImageClass: 'object-center scale-[1.48] group-hover:scale-[1.54]',
    image: PRODUCT_IMAGES.slimePeachCrunch,
    fallbackGradient: 'from-[#F6C6AD] via-[#F3D1DC] to-[#FFF9EB]',
  },
  {
    id: 'wakppu-ball',
    category: 'wakppu',
    categoryLabel: '왁뿌볼',
    name: '파스텔 왁뿌볼',
    spec: '2개입 · 매트 왁스 껍질 & 소프트 코어',
    scent: '무향 · 파우더리 마감',
    textureLevel: '깨지는 왁스 껍질 & 말랑 코어',
    description:
      '겉면의 얇은 왁스 껍질을 눌러 깨면 속에 숨겨진 반전 색상의 말랑한 코어가 나타납니다.',
    volume: '2개입 세트 (버터 옐로 1 + 소프트 피치 1 · 개별 완충 포장)',
    baseType: '수제 매트 파스텔 왁스 셸 & 말랑 소프트 코어',
    stickiness: '무향 · 파우더리한 겉면 마감',
    soundProfile: '빠지직 껍질이 갈라지는 바삭한 크랙 사운드',
    detailHeadline: '두 손가락으로 꾹 누르면 얇은 껍질이 깨지는 반전 촉감',
    detailStory:
      '파스텔 톤 매트 왁스로 겉을 감싸고, 그 안에 톡 튀는 컬러의 말랑한 속살을 채운 수제 왁뿌볼입니다. 천천히 누르다가 껍질이 바삭하게 갈라지는 순간의 손맛이 재미있어요.',
    detailPoints: [
      '버터 옐로 1알 + 소프트 피치 1알 껍질 속 숨겨진 반전 코어 컬러',
      '작업실에서 껍질 두께를 일정하게 하나하나 수작업 코팅',
      '단단히 쥐었다 깨뜨린 뒤 속살을 주무르는 2단계 감각 놀이',
    ],
    careNotes: [
      '왁스 껍질이 부서질 때 작은 조각이 나올 수 있으므로 책상 위 트레이나 종이 위에서 눌러 주세요.',
      '껍질을 깨기 전에는 부드럽게 만지며 외형의 점토성 변형을 먼저 느껴 보세요.',
      '직사광선과 높은 열기를 피해 서늘한 곳에 보관하시면 껍질 컨디션이 오래 유지됩니다.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.wakppuPastel,
        caption: '파스텔 왁뿌볼 실물 구성',
      },
      {
        src: PRODUCT_IMAGES.sceneCozyDesk,
        caption: '책상 위 데스크테리어 & 놀이',
      },
      {
        src: PRODUCT_IMAGES.setBest,
        caption: '전체 컬렉션 컬러 조화',
      },
    ],
    price: 6500,
    shopTitle: '파스텔 왁뿌볼 2개입',
    circleImageClass: 'object-center scale-[1.08] group-hover:scale-[1.15]',
    image: PRODUCT_IMAGES.wakppuPastel,
    fallbackGradient: 'from-[#F7E6A1] via-[#FFF9EB] to-[#F6C6AD]',
  },
  {
    id: 'wakppu-strawberry',
    category: 'wakppu',
    categoryLabel: '왁뿌볼',
    name: '베리요거트 왁뿌볼',
    spec: '2개입 · 스트로베리 핑크 & 블루베리 라벤더 투톤 왁스',
    scent: '상큼 달콤한 베리요거트 향',
    textureLevel: '바삭 깨지는 셸 & 촉촉 베리 코어',
    description:
      '부드러운 스트로베리 핑크와 은은한 블루베리 라벤더 투톤 얇은 왁스 껍질 속에 달콤한 베리 크림 컬러의 말랑한 코어를 채운 로맨틱 왁뿌볼입니다.',
    volume: '2개입 세트 (스트로베리 핑크 1 + 블루베리 라벤더 1)',
    baseType: '베리요거트 투톤 매트 왁스 셸 & 스무스 코어',
    stickiness: '보송보송 파우더리 마감 · 2단계 촉감',
    soundProfile: '경쾌하게 빠지직 갈라지는 얇은 크랙 사운드',
    detailHeadline: '핑크·라벤더 베리요거트 껍질을 톡 깨뜨리면 나타나는 진한 베리 반전 코어',
    detailStory:
      '손에 쥐기만 해도 기분이 포근해지는 스트로베리 핑크와 블루베리 라벤더 파스텔 투톤 왁스 셸을 두 겹 얇게 코팅했습니다. 천천히 지압하듯 누르면 점토처럼 형태가 바뀌다가 바삭하게 갈라지며 촉촉한 베리 크림 코어가 드러납니다.',
    detailPoints: [
      '스트로베리 핑크 1알 + 블루베리 라벤더 1알 파스텔 투톤 구성',
      '얇고 균일한 두께로 부드럽게 부서지는 수제 왁스 코팅',
      '은은하게 남는 베리요거트 향기',
    ],
    careNotes: [
      '왁스 조각이 흩어지지 않도록 작은 접시나 트레이 위에서 깨뜨려 주세요.',
      '껍질을 깬 뒤 속 코어는 말랑한 스퀴시처럼 주무르며 오래 즐기실 수 있습니다.',
      '직사광선과 고온을 피해 서늘한 실온에 보관해 주세요.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.wakppuStrawberry,
        caption: '베리요거트 왁뿌볼 2개입 구성',
      },
      {
        src: PRODUCT_IMAGES.wakppuPastel,
        caption: '말랑상점 왁뿌볼 컬러 시리즈',
      },
      {
        src: PRODUCT_IMAGES.sceneCozyDesk,
        caption: '책상 위 연출 컷',
      },
    ],
    price: 6900,
    shopTitle: '베리요거트 왁뿌볼 2개입',
    circleImageClass: 'object-center scale-[1.08] group-hover:scale-[1.15]',
    image: PRODUCT_IMAGES.wakppuStrawberry,
    fallbackGradient: 'from-[#F3D1DC] via-[#E5D4F0] to-[#FFF9EB]',
  },
  {
    id: 'wakppu-mint',
    category: 'wakppu',
    categoryLabel: '왁뿌볼',
    name: '민트버터 왁뿌볼',
    spec: '2개입 · 민트 & 피스타치오 왁스 & 탱글 코어',
    scent: '산뜻한 스위트 민트 향',
    textureLevel: '톡 깨지는 쿨톤 왁스 & 탱글 코어',
    description:
      '상쾌한 파스텔 민트와 피스타치오 크림 투톤 왁스 껍질이 또렷하게 갈라지며 탄력 있는 속살이 나오는 시원한 매력의 왁뿌볼입니다.',
    volume: '2개입 세트 (민트 1 + 피스타치오 1)',
    baseType: '민트·피스타치오 투톤 왁스 셸 & 탄력 코어',
    stickiness: '깔끔한 매트 마감 · 산뜻한 손맛',
    soundProfile: '또렷하고 경쾌하게 울리는 더블 크랙 사운드',
    detailHeadline: '보기만 해도 시원한 민트 · 피스타치오 투톤 왁스 크랙',
    detailStory:
      '두 알이 각각 은은한 민트 크림과 피스타치오 버터 컬러로 마감되어 시각적인 청량감을 더했습니다. 다른 라인업보다 왁스 층을 살짝 도톰하게 입혀 손끝으로 누를 때 묵직하게 버티다 톡 깨지는 쾌감이 뛰어납니다.',
    detailPoints: [
      '민트 1알 + 피스타치오 1알 투톤 컬러 구성',
      '도톰한 왁스 셸 덕분에 더욱 또렷하게 느껴지는 파열감',
      '머리 아픈 화함 없이 산뜻하고 달콤한 스위트 민트 향',
    ],
    careNotes: [
      '도톰한 왁스 특성상 두 손가락으로 천천히 압력을 모으면 더욱 경쾌하게 갈라집니다.',
      '작은 트레이나 종이 위에서 플레이하면 왁스 조각 정리가 간편합니다.',
      '열기에 약하므로 난방기구 옆이나 햇볕 아래 보관을 피해 주세요.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.wakppuMint,
        caption: '민트 · 피스타치오 투톤 왁뿌볼 구성',
      },
      {
        src: PRODUCT_IMAGES.sceneCozyDesk,
        caption: '책상 위 자연광 연출 컷',
      },
      {
        src: PRODUCT_IMAGES.wakppuPastel,
        caption: '수제 왁뿌볼 라인업 비교',
      },
    ],
    price: 6900,
    shopTitle: '민트버터 왁뿌볼 2개입',
    circleImageClass: 'object-center scale-[1.08] group-hover:scale-[1.15]',
    image: PRODUCT_IMAGES.wakppuMint,
    fallbackGradient: 'from-[#D8EFE5] via-[#FFF9EB] to-[#F7E6A1]',
  },
  {
    id: 'slime-wakppu-set',
    category: 'set',
    categoryLabel: '베스트 세트',
    name: '베스트 세트',
    spec: '밀크 클라우드 슬라임(150ml) + 피치 슈가 크런치(150ml) + 베리요거트 왁뿌볼(2개입)',
    scent: '우유 솜사탕 · 복숭아 에이드 · 베리요거트',
    textureLevel: '2,700원 할인 · 10% 세트 특가',
    description:
      '밀크 클라우드 슬라임, 피치 슈가 크런치 슬라임과 베리요거트 왁뿌볼을 한 번에 담았습니다. 단품 합계(26,900원) 대비 10% 할인 혜택으로 만나 보세요.',
    volume: '밀크 클라우드 150ml + 피치 슈가 크런치 150ml + 베리요거트 왁뿌볼 2개입',
    baseType: '말랑상점 인기 3종 고정 조합 세트',
    stickiness: '클라우드 · 크런치 · 크랙 올인원 · 10% 할인',
    soundProfile: '포슬 사운드 · 오독 크런치 · 바삭 크랙 3종 모두 체험',
    detailHeadline: '인기 3종을 한 번에 담는 베스트 세트 (10% 할인)',
    detailStory:
      '구름처럼 폭신한 밀크 클라우드 슬라임, 오독오독 바삭한 피치 슈가 크런치 슬라임, 핑크·라벤더 투톤의 베리요거트 왁뿌볼까지 말랑상점의 인기 3종을 한 상자에 담았습니다.',
    detailPoints: [
      '단품 개별 구매 대비 10% 할인 (정가 26,900원 → 24,200원)',
      '밀크 클라우드 + 피치 슈가 크런치 + 베리요거트 왁뿌볼 인기 3종 조합',
      '선물용으로도 만족도 높은 파스텔 풀 패키지 + 전용 액티베이터 동봉',
    ],
    careNotes: [
      '슬라임 2종과 왁뿌볼이 파손·누수 없도록 개별 에어캡 완충 포장되어 출고됩니다.',
      '선물용으로 구매하시는 경우 결제 시 배송 요청란에 메모를 남겨 주시면 확인 후 발송해 드립니다.',
      '전용 액티베이터와 제품별 보관 안내 카드가 함께 동봉됩니다.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.setBest,
        caption: '베스트 세트 시그니처 구성',
      },
      {
        src: PRODUCT_IMAGES.slimeCloud,
        caption: '구성 1 · 밀크 클라우드 슬라임 150ml',
      },
      {
        src: PRODUCT_IMAGES.slimePeachCrunch,
        caption: '구성 2 · 피치 슈가 크런치 150ml',
      },
      {
        src: PRODUCT_IMAGES.wakppuStrawberry,
        caption: '구성 3 · 베리요거트 왁뿌볼 2개입',
      },
    ],
    originalPrice: 26900,
    price: 24200,
    discountRate: '10% 할인',
    shopTitle: '베스트 세트',
    circleImageClass: 'object-[50%_52%] scale-[1.0] group-hover:scale-[1.06]',
    image: PRODUCT_IMAGES.setBest,
    fallbackGradient: 'from-[#F7E6A1] via-[#F3D1DC] to-[#F6C6AD]',
  },
  {
    id: 'custom-diy-set',
    category: 'set',
    categoryLabel: '자유 선택 세트',
    name: '내 맘대로 세트',
    spec: '전체 7종(슬라임 4종 · 왁뿌볼 3종) 중 자유롭게 3개 선택',
    scent: '선택한 3개 제품 조합에 따라 상이',
    textureLevel: '전체 7종 중 3개 자유 선택 · 5% 할인',
    description:
      '전체 7종(슬라임 4종, 왁뿌볼 3종) 중 원하는 제품 3개를 자유롭게 골라 담는 커스텀 세트입니다. 선택한 3개 제품 정가 합계에서 5% 할인이 자동 적용됩니다.',
    volume: '전체 7종 중 자유 선택 3개 (중복 선택 가능)',
    baseType: '취향 맞춤 골라 담기 커스텀 세트',
    stickiness: '슬라임·왁뿌볼 7종 중 자유 3개 조합 · 5% 할인',
    soundProfile: '내가 고른 3가지 촉감 & 사운드 조합',
    detailHeadline: '전체 7종 중 내 취향대로 3개 골라 담는 커스텀 세트 (5% 할인)',
    detailStory:
      '클리어·버터·밀크 클라우드·피치 슈가 크런치 슬라임 4종과 파스텔·베리요거트·민트버터 왁뿌볼 3종 중 원하는 제품 3개를 자유롭게 고를 수 있습니다. 같은 제품을 중복 선택할 수도 있으며, 선택한 3개 정가 합계에서 5% 할인이 자동 적용됩니다.',
    detailPoints: [
      '전체 7종(슬라임 4종 · 왁뿌볼 3종) 중 자유롭게 3개 선택 (중복 가능)',
      '선택한 3개 제품 정가 합계에서 5% 즉시 할인 자동 적용',
      '개별 에어캡 완충 포장 + 보관 안내 카드 동봉 (슬라임 포함 시 전용 액티베이터 동봉)',
    ],
    careNotes: [
      '선택하신 3개 제품이 파손·누수 없도록 개별 완충 포장되어 출고됩니다.',
      '제품별 보관 안내 카드가 기본 동봉되며, 슬라임이 포함된 구성에는 전용 액티베이터가 함께 발송됩니다.',
      '조합별로 장바구니에 각각 담을 수 있어 여러 가지 세트를 한 번에 주문하실 수 있습니다.',
    ],
    gallery: [
      {
        src: PRODUCT_IMAGES.setCustomDiy,
        caption: '내 맘대로 세트 (전체 7종 중 3개 선택)',
      },
    ],
    originalPrice: 19500,
    price: 18500,
    discountRate: '5% 할인',
    shopTitle: '내 맘대로 세트',
    circleImageClass: 'object-[50%_52%] scale-[1.0] group-hover:scale-[1.06]',
    image: PRODUCT_IMAGES.setCustomDiy,
    fallbackGradient: 'from-[#F3D1DC] via-[#FFF9EB] to-[#D8EFE5]',
  },
];

const CARE_ADDON_PRODUCTS: Product[] = [
  {
    id: 'addon-container',
    category: 'slime',
    categoryLabel: '케어 소품',
    name: '이중 밀폐 여분 보관통 (150ml)',
    spec: '150ml · 이중 실링 밀폐 용기',
    scent: '무향',
    textureLevel: '마름 방지 · 여분 보관용',
    description: '슬라임이 마르지 않도록 꽉 잠기는 말랑상점 전용 이중 밀폐 여분 용기입니다.',
    volume: '150ml (뚜껑 포함 1개)',
    baseType: '안전 PP 밀폐 용기',
    stickiness: '마름 방지 여분 용기',
    soundProfile: '보관용 애드온',
    detailHeadline: '슬라임을 오래오래 촉촉하게 보관하는 여분 용기',
    detailStory: '불어난 슬라임을 나눠 담거나 깨진 용기를 교체할 때 유용한 150ml 전용 밀폐 보관통입니다.',
    detailPoints: ['이중 실링 구조로 수분 증발 최소화', '불어난 버터·클라우드 슬라임 소분 보관 추천'],
    careNotes: ['미지근한 물로 가볍게 세척 후 물기를 말려 사용해 주세요.'],
    gallery: [],
    price: 1000,
    shopTitle: '여분 밀폐 보관통',
    circleImageClass: 'object-center',
    image: PRODUCT_IMAGES.slimeClear,
    fallbackGradient: 'from-[#D8EFE5] via-[#FFF9EB] to-[#F7E6A1]',
  },
  {
    id: 'addon-activator',
    category: 'slime',
    categoryLabel: '케어 소품',
    name: '전용 액티베이터 리필 (50ml)',
    spec: '50ml · 녹은 슬라임 점도 복구',
    scent: '무향',
    textureLevel: '녹은 슬라임 쫀쫀하게 복구',
    description: '여름철이나 실내 열기로 묽어진 슬라임을 1~2방울만으로 쫀쫀하게 되살려 줍니다.',
    volume: '50ml (드로퍼 캡)',
    baseType: '정제수 기반 전용 점도 조절액',
    stickiness: '손 묻음·끈적임 해결',
    soundProfile: '슬라임 필수 케어',
    detailHeadline: '녹고 끈적해진 슬라임을 새것처럼 쫀쫀하게',
    detailStory: '한 번에 많이 넣지 않고 1~2방울씩 나눠 섞어 쓰면 어떤 슬라임도 쉽게 최적의 점도로 맞출 수 있습니다.',
    detailPoints: ['방울 조절이 쉬운 전용 드로퍼 용기', '여름철 배송 직후·장기간 플레이 후 필수 케어'],
    careNotes: ['음용 금지, 눈에 들어가지 않도록 주의하고 어린이 손이 닿지 않는 곳에 보관해 주세요.'],
    gallery: [],
    price: 1500,
    shopTitle: '액티베이터 리필 50ml',
    circleImageClass: 'object-center',
    image: PRODUCT_IMAGES.slimeClear,
    fallbackGradient: 'from-[#E2F0FA] via-[#FFF9EB] to-[#F7E6A1]',
  },
  {
    id: 'addon-glycerin',
    category: 'slime',
    categoryLabel: '케어 소품',
    name: '소프트 글리세린 (30ml)',
    spec: '30ml · 딱딱한 슬라임 유연화',
    scent: '무향',
    textureLevel: '굳은 슬라임 말랑하게 복구',
    description: '겨울철 추위나 과도한 액티베이터 사용으로 딱딱해진 슬라임을 말랑하게 풀어 줍니다.',
    volume: '30ml (드로퍼 캡)',
    baseType: '화장품 등급 식물성 글리세린',
    stickiness: '딱딱함·끊어짐 해결',
    soundProfile: '겨울철 추천 케어',
    detailHeadline: '딱딱하게 굳은 슬라임을 부드럽고 유연하게',
    detailStory: '액티베이터를 너무 많이 넣었거나 겨울철 차갑게 굳은 슬라임에 1~2방울 섞으면 말랑한 촉감이 살아납니다.',
    detailPoints: ['화장품 등급 원료로 순하고 부드러운 유연화', '클리어·버터·크런치 전 제품 호환'],
    careNotes: ['한 번에 너무 많이 넣으면 묽어질 수 있으니 1~2방울씩 천천히 조절해 주세요.'],
    gallery: [],
    price: 1500,
    shopTitle: '소프트 글리세린 30ml',
    circleImageClass: 'object-center',
    image: PRODUCT_IMAGES.slimeClear,
    fallbackGradient: 'from-[#F6C6AD] via-[#FFF9EB] to-[#F7E6A1]',
  },
];

function CartItemThumbnail({
  productId,
  image,
  alt,
  sizeClass = 'h-11 w-11 rounded-[10px]',
}: {
  productId: string;
  image: string;
  alt: string;
  sizeClass?: string;
}) {
  if (productId === 'addon-activator') {
    return (
      <div
        aria-hidden="true"
        className={`${sizeClass} shrink-0 flex items-center justify-center border border-[#765B48]/14 bg-[#E6F3FA] text-[#3B6B8A]`}
      >
        <Droplets className="h-5 w-5" />
      </div>
    );
  }
  if (productId === 'addon-glycerin') {
    return (
      <div
        aria-hidden="true"
        className={`${sizeClass} shrink-0 flex items-center justify-center border border-[#765B48]/14 bg-[#F6C6AD]/45 text-[#8A4B33]`}
      >
        <Sparkles className="h-5 w-5" />
      </div>
    );
  }
  if (productId === 'addon-container') {
    return (
      <div
        aria-hidden="true"
        className={`${sizeClass} shrink-0 flex items-center justify-center border border-[#765B48]/14 bg-[#D8EFE5]/70 text-[#2E6248]`}
      >
        <Package className="h-5 w-5" />
      </div>
    );
  }
  return (
    <SafeImage
      src={image}
      alt={alt}
      variant="thumb"
      fallbackTitle={alt}
      className={`${sizeClass} shrink-0 object-cover border border-[#765B48]/12`}
    />
  );
}

const MOOD_OPTIONS: MoodOption[] = [
  {
    id: 'study',
    label: '공부·업무 후 손목이 뻐근할 때',
    headline: '책상 위 3분, 손끝 스트레칭이 필요한 순간',
    detail:
      '화면을 오래 보며 굳어 있던 손가락을 가볍게 움직여 보세요.\n슬라임을 천천히 늘리고 만지는 감각 리듬만으로도 답답함이 차분하게 가라앉습니다.',
    recommendedLabel: '슬라임',
    recommendedCategory: 'slime',
  },
  {
    id: 'night',
    label: '잠들기 전 머릿속이 복잡할 때',
    headline: '조용한 ASMR과 말랑한 감촉으로 하루 마무리',
    detail:
      '복잡한 생각 대신 손끝에서 바삭하고 말랑하게 부서지는 왁뿌볼의 감각과 소리에 집중해 보세요.',
    recommendedLabel: '왁뿌볼',
    recommendedCategory: 'wakppu',
  },
  {
    id: 'gift',
    label: '무채색 일상에 작은 기분 전환이 필요할 때',
    headline: '보기만 해도 맑아지는 데스크 위 감각 메이트',
    detail:
      '유리알처럼 투명한 슬라임과 파스텔 왁뿌볼이 책상 한쪽을 환하게 채워 줍니다.\n왁뿌볼과 슬라임을 번갈아 만지며 오늘의 기분을 부드럽게 바꿔 보세요.',
    recommendedLabel: '왁뿌볼 & 슬라임',
    recommendedCategory: 'set',
  },
];


interface ReviewItem {
  id: string;
  userId?: string;
  productId?: string;
  headline?: string;
  author: string;
  role: string;
  rating: string;
  ratingStars: number;
  product: string;
  category: 'slime' | 'wakppu' | 'set';
  date: string;
  isBest?: boolean;
  isUserCreated?: boolean;
  createdAtMs?: number;
  quote: string;
}

const REVIEW_ROLE_PRESETS = [
  '힐링용 구매',
  '선물 구매',
  '재구매 고객',
  '데스크테리어',
  'ASMR 취미',
];

const REVIEW_RATING_LABELS: Record<number, string> = {
  5: '5점 · 너무 만족해요',
  4: '4점 · 기분 좋게 즐겼어요',
  3: '3점 · 무난하게 괜찮아요',
  2: '2점 · 조금 아쉬워요',
  1: '1점 · 많이 아쉬워요',
};

function formatReviewDate(ts: number): string {
  const date = new Date(ts);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}.${month}.${day}`;
}

type FaqCategory = 'slime' | 'wakppu' | 'shipping';

interface FaqItem {
  id: string;
  category: FaqCategory;
  categoryLabel: string;
  question: string;
  answer: string;
  tip?: string;
}

const FAQ_ITEMS: FaqItem[] = [
  {
    id: 'faq-melted',
    category: 'slime',
    categoryLabel: '슬라임 관리',
    question: '슬라임이 녹아서 손에 묻을 때는 어떻게 대처하나요?',
    answer:
      '여름철이나 실내 온도가 높을 때, 혹은 손에 열이 많을 때는 슬라임 베이스가 자연스럽게 묽어질 수 있습니다.\n동봉된 전용 액티베이터를 2~3방울 떨어뜨린 뒤 손끝으로 빠르게 톡톡 치며 반죽해 주세요. 한 번에 해결되지 않으면 2방울씩 추가하며 농도를 맞추시면 원래의 쫀득한 촉감으로 돌아옵니다.',
    tip: '만지기 전 손을 차가운 물로 씻고 물기를 완전히 닦거나, 핸드크림을 아주 얇게 바르면 손 묻음이 크게 줄어듭니다.',
  },
  {
    id: 'faq-activator',
    category: 'slime',
    categoryLabel: '슬라임 관리',
    question: '동봉된 전용 액티베이터는 얼마나, 어떻게 사용해야 하나요?',
    answer:
      '전용 액티베이터는 슬라임의 점도를 잡아주는 농도 조절액입니다. 한 번에 많은 양을 넣으면 슬라임이 단단하게 끊어질 수 있으므로 반드시 2~3방울씩 소량 나눠 넣고 30초 이상 충분히 반죽하며 상태를 확인해 주세요.\n만약 너무 단단해졌다면 따뜻한 실내에 1시간 정도 두거나, 핸드크림·글리세린을 콩알만큼 섞어 주무르면 다시 부드러워집니다.',
    tip: '전용 액티베이터는 슬라임 및 슬라임이 포함된 세트에 기본 동봉되며, 왁뿌볼만 구성된 주문에는 별도로 필요하지 않아 포함되지 않습니다.',
  },
  {
    id: 'faq-wakppu-after',
    category: 'wakppu',
    categoryLabel: '왁뿌볼',
    question: '왁뿌볼은 겉면을 깨고 난 뒤 어떻게 보관하고 즐기나요?',
    answer:
      '왁뿌볼의 바삭한 겉면을 손끝으로 깬 뒤에는, 잘게 부서진 왁스 조각과 안쪽의 말랑한 베이스가 자연스럽게 어우러져 색다른 크런치·버터 촉감으로 오래 즐길 수 있습니다.\n플레이를 마친 뒤에는 내용물이 마르지 않도록 밀폐 용기나 지퍼백에 넣어 직사광선을 피해 서늘한 곳에 보관해 주세요. (별도 전용 용기는 케어 용품에서 추가 구매하실 수 있어요.)',
    tip: '왁스 조각이 떨어지지 않도록 깔끔한 책상 위나 트레이 위에서 깨시면 더욱 깔끔하게 즐기실 수 있습니다.',
  },
  {
    id: 'faq-shipping-damage',
    category: 'shipping',
    categoryLabel: '배송 · 교환',
    question: '배송 중 용기가 파손되거나 왁뿌볼이 깨져서 도착하면 교환되나요?',
    answer:
      '출고 전 전 제품 상태 점검 후 이중 실링 용기와 에어캡으로 꼼꼼히 완충 포장해 발송합니다.\n그럼에도 택배 이동 중 용기 파손, 내용물 누수, 왁뿌볼 사전 파손 또는 오배송이 발생한 경우 수령 후 7일 이내에 제품 사진을 고객센터(hello@mallangshop.kr / 02-6480-9210 · 가상 정보)로 보내 주시면 확인 즉시 100% 무상 재발송 또는 교환을 도와드립니다.',
  },
  {
    id: 'faq-cold-stiff',
    category: 'slime',
    categoryLabel: '슬라임 관리',
    question: '겨울철 배송 직후 슬라임이 차갑고 단단해요.',
    answer:
      '날씨가 추운 계절에는 배송 중 낮은 기온 때문에 슬라임이 일시적으로 단단하게 굳어 도착할 수 있습니다.\n이때 액티베이터를 넣지 마시고 뚜껑을 닫은 채 따뜻한 실내(약 20~24℃)에 30분~1시간 정도 두어 상온으로 맞춰 주신 뒤 천천히 늘려 주시면 원래의 부드러운 텐션이 살아납니다.',
  },
  {
    id: 'faq-clear-cloudy',
    category: 'slime',
    categoryLabel: '슬라임 관리',
    question: '클리어 슬라임을 만지고 나니 투명하던 색이 뿌옇게 변했어요.',
    answer:
      '클리어 베이스를 늘리고 접는 과정에서 미세한 기포가 들어가 일시적으로 뿌옇게 보이는 자연스러운 현상입니다.\n사용 후 용기 뚜껑을 꽉 닫아 서늘한 곳에 2~3일 정도 가만히 숙성시켜 두면 기포가 위로 빠져나가면서 다시 유리알처럼 맑고 투명한 상태로 돌아옵니다.',
  },
  {
    id: 'faq-safety',
    category: 'wakppu',
    categoryLabel: '제품 · 안전',
    question: '어린이와 함께 사용해도 안전한가요? 권장 연령이 궁금해요.',
    answer:
      '어린이제품 안전특별법 안전 기준을 준수하는 콘셉트로 구성된 시연용 쇼핑몰입니다(사이트에 표기된 KC 안전확인 번호는 예시입니다).\n권장 사용 연령은 만 8세 이상이며, 어린이가 사용할 경우 입에 넣지 않도록 보호자 동반 하에 즐겨 주시고 사용 전후 흐르는 물에 손을 깨끗이 씻어 주세요.',
  },
  {
    id: 'faq-delivery-time',
    category: 'shipping',
    categoryLabel: '배송 · 교환',
    question: '주문 후 배송은 얼마나 걸리며, 무료 배송 기준은 어떻게 되나요?',
    answer:
      '결제 완료 후 작업실 검수 및 완충 포장을 거쳐 평일 기준 평균 2~3일 이내에 도착합니다(주말·공휴일 제외).\n배송비는 3,000원이며, 30,000원 이상 구매 시 무료 배송 혜택이 자동으로 적용됩니다. 로그인 후 우측 상단 장바구니의 [결제 · 배송] 탭에서 실시간 배송 단계도 확인하실 수 있습니다.',
  },
];

const REVIEWS: ReviewItem[] = [
  {
    id: 'rev-1',
    headline: '손에 안 묻고 향이 은은해서 좋아요',
    author: '김*연',
    role: '대학생',
    rating: '5.0',
    ratingStars: 5,
    product: '버터 슬라임',
    category: 'slime',
    date: '2026.04.18',
    isBest: true,
    quote:
      '도서관 갔다 와서 자기 전에 10분씩 만지는데 손에 거의 안 묻고 향이 은은해서 좋아요. 폰 보는 시간 대신 버터 슬라임 만지면서 쉬고 있어요.',
  },
  {
    id: 'rev-2',
    headline: '껍질 깨지는 느낌이 완전 중독적~',
    author: '박*우',
    role: '일러스트레이터',
    rating: '5.0',
    ratingStars: 5,
    product: '파스텔 왁뿌볼',
    category: 'wakppu',
    date: '2026.04.11',
    isBest: true,
    quote:
      '작업하다 막힐 때 꾹 누르면 묵직하게 버티다 껍질이 바삭 깨지는 느낌이 중독적이에요. 책상 위에 올려두기만 해도 귀여워서 자꾸 손이 가네요.',
  },
  {
    id: 'rev-3',
    headline: '유리알처럼 맑고 투명해서 예뻐요',
    author: '이*준',
    role: '직장인',
    rating: '5.0',
    ratingStars: 5,
    product: '클리어 슬라임',
    category: 'slime',
    date: '2026.04.03',
    isBest: true,
    quote:
      '진짜 유리처럼 맑고 투명해서 예쁘고 손에 거의 안 묻어요. 퇴근하고 책상에서 기포 톡톡 터뜨리다 보면 스트레스 풀리네요.',
  },
  {
    id: 'rev-4',
    headline: '세트 구성 알차서 잘 샀어요',
    author: '정*아',
    role: '재구매',
    rating: '5.0',
    ratingStars: 5,
    product: '베스트 세트',
    category: 'set',
    date: '2026.03.29',
    quote:
      '지난번에 버터 슬라임만 샀다가 이번엔 세트로 샀는데 10% 할인에 구성도 알차서 만족해요. 같이 온 액티베이터 덕분에 농도 맞추기도 쉬웠어요.',
  },
  {
    id: 'rev-5',
    headline: '바삭한 소리와 촉감 대비가 대박',
    author: '최*민',
    role: '디자이너',
    rating: '5.0',
    ratingStars: 5,
    product: '파스텔 왁뿌볼',
    category: 'wakppu',
    date: '2026.03.22',
    quote:
      '체험존에서 미리 눌러 보고 신기해서 바로 주문했어요. 실제 왁스 껍질 깨질 때 바삭한 소리랑 안쪽 보드라운 촉감 차이가 기대 이상이에요.',
  },
  {
    id: 'rev-6',
    headline: '포장 꼼꼼하고 바닐라 피치 향 최고',
    author: '한*솔',
    role: '교사',
    rating: '5.0',
    ratingStars: 5,
    product: '버터 슬라임',
    category: 'slime',
    date: '2026.03.17',
    quote:
      '포장이 이중 실링으로 꼼꼼해서 전혀 새지 않고 도착했어요. 바닐라 피치 향이 세지 않고 은은해서 계속 만지게 되네요.',
  },
  {
    id: 'rev-7',
    headline: '기포 터지는 소리 듣는 재미가 있어요',
    author: '윤*서',
    role: '수험생',
    rating: '5.0',
    ratingStars: 5,
    product: '클리어 슬라임',
    category: 'slime',
    date: '2026.03.09',
    quote:
      '인강 들으면서 잠깐 쉴 때 기포 소리 듣는 재미로 꺼내요. 이틀 정도 두면 기포가 빠져서 다시 유리처럼 맑아지는 것도 좋아요.',
  },
  {
    id: 'rev-8',
    headline: '손 뻐근할 때 스트레스 풀기 좋아요',
    author: '강*호',
    role: '개발자',
    rating: '4.0',
    ratingStars: 4,
    product: '파스텔 왁뿌볼',
    category: 'wakppu',
    date: '2026.03.04',
    quote:
      '키보드 오래 치고 손 뻐근할 때 한 번씩 꾹 누르면 시원해요. 깨질 때 왁스 조각이 떨어질 수 있어서 작은 트레이 위에서 만지면 딱 좋아요.',
  },
  {
    id: 'rev-9',
    headline: '파스텔 색감이라 선물용으로 딱이에요',
    author: '송*진',
    role: '선물 구매',
    rating: '5.0',
    ratingStars: 5,
    product: '베스트 세트',
    category: 'set',
    date: '2026.02.25',
    quote:
      '색감이 파스텔 톤이라 선물 상자 여는 기분이었어요. 친구랑 하나씩 나눠 갖고 왁뿌볼도 같이 깨 보면서 한참 웃었습니다.',
  },
  {
    id: 'rev-10',
    headline: '폭신한 생크림 질감이라 계속 손이 가요',
    author: '임*은',
    role: '작가',
    rating: '5.0',
    ratingStars: 5,
    product: '버터 슬라임',
    category: 'slime',
    date: '2026.02.18',
    quote:
      '폭신폭신한 생크림 질감이라 힘 많이 안 줘도 부드럽게 늘어나요. 시판 제품보다 밀도감이 탄탄해서 오래 가지고 놀 수 있어요.',
  },
  {
    id: 'rev-11',
    headline: '기분 따라 골라 만지는 재미가 있어요',
    author: '조*현',
    role: '직장인',
    rating: '5.0',
    ratingStars: 5,
    product: '베스트 세트',
    category: 'set',
    date: '2026.02.11',
    quote:
      '하나만 고르기 어려워서 세트로 샀는데, 그날 기분에 따라 클라우드·크런치·왁뿌볼을 번갈아 만질 수 있어 후회 없었어요.',
  },
  {
    id: 'rev-12',
    headline: '배송 빠르고 화이트 피치 향이 좋아요',
    author: '백*우',
    role: '대학생',
    rating: '5.0',
    ratingStars: 5,
    product: '클리어 슬라임',
    category: 'slime',
    date: '2026.02.04',
    quote:
      '화이트 피치 향이 은은해서 기숙사 방에서도 부담 없이 만질 수 있어요. 배송도 이틀 만에 안전하게 잘 왔습니다.',
  },
  {
    id: 'rev-13',
    headline: '구름처럼 포슬포슬하고 가루 날림 없어요',
    author: '서*윤',
    role: '대학원생',
    rating: '5.0',
    ratingStars: 5,
    product: '밀크 클라우드 슬라임',
    category: 'slime',
    date: '2026.05.02',
    quote:
      '구름 만지는 것처럼 포슬포슬하고 가루 떨어짐이 적어서 침대 옆에 두고 만져요. 우유 솜사탕 향도 부담 없이 포근해요.',
  },
  {
    id: 'rev-14',
    headline: '오독오독 크런치 소리가 예술이에요',
    author: '문*지',
    role: '직장인',
    rating: '5.0',
    ratingStars: 5,
    product: '피치 슈가 크런치',
    category: 'slime',
    date: '2026.04.27',
    quote:
      '비즈가 빠지지 않고 베이스에 쫀쫀하게 붙어 있어서 오독오독 누를 때마다 소리가 진짜 좋아요. 복숭아 참도 귀엽습니다.',
  },
  {
    id: 'rev-15',
    headline: '핑크·연보라 실물이 훨씬 예뻐요!',
    author: '안*빈',
    role: '선물 구매',
    rating: '5.0',
    ratingStars: 5,
    product: '베리요거트 왁뿌볼',
    category: 'wakppu',
    date: '2026.04.23',
    quote:
      '핑크랑 연보라 투톤 색감이 실물이 훨씬 예뻐요! 얇은 껍질이 톡 깨지면서 베리 속살이 나올 때 쾌감이 좋아서 또 살 예정이에요.',
  },
  {
    id: 'rev-16',
    headline: '민트 투톤 조합이 상쾌하고 묵직해요',
    author: '노*훈',
    role: '기획자',
    rating: '5.0',
    ratingStars: 5,
    product: '민트버터 왁뿌볼',
    category: 'wakppu',
    date: '2026.04.14',
    quote:
      '민트랑 피스타치오 투톤 조합이 상쾌하고 껍질이 살짝 도톰해서 깨질 때 손맛이 묵직해요. 오후에 졸릴 때 하나씩 만지면 잠이 깨요.',
  },
];

function CloudIllustration({ className = '' }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 120 72"
      fill="none"
      aria-hidden="true"
      className={className}
    >
      <path
        d="M28 58H94C104.5 58 113 49.5 113 39C113 29.4 105.9 21.5 96.7 20.2C93.2 10.7 84.1 4 73.4 4C61.3 4 51.2 12.6 49.1 24C47.1 23.1 44.9 22.6 42.5 22.6C33.4 22.6 26 30 26 39.1C26 39.6 26 40.1 26.1 40.6C18.2 41.6 12 48.4 12 56.5C12 57.3 19.2 58 28 58Z"
        fill="#FFF9EB"
        stroke="#765B48"
        strokeWidth="2.5"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <circle cx="56" cy="37" r="2.2" fill="#765B48" />
      <circle cx="72" cy="37" r="2.2" fill="#765B48" />
      <path
        d="M61 42C62.4 43.8 65.6 43.8 67 42"
        stroke="#765B48"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <ellipse cx="49" cy="41" rx="3.2" ry="1.8" fill="#F3D1DC" />
      <ellipse cx="79" cy="41" rx="3.2" ry="1.8" fill="#F3D1DC" />
    </svg>
  );
}

function FeatureIllustration({ type }: { type: 'soft' | 'color' | 'play' }) {
  if (type === 'soft') {
    return (
      <svg viewBox="0 0 80 64" fill="none" aria-hidden="true" className="w-16 h-13">
        <path
          d="M14 44C14 31 24 20 39 20C54 20 66 29 66 42C66 51 56 54 40 54C24 54 14 51 14 44Z"
          fill="#F7E6A1"
          stroke="#765B48"
          strokeWidth="2.5"
        />
        <path
          d="M26 22C29 14 35 10 40 10C45 10 50 14 53 21"
          stroke="#765B48"
          strokeWidth="2.5"
          strokeLinecap="round"
        />
        <circle cx="34" cy="36" r="2" fill="#765B48" />
        <circle cx="46" cy="36" r="2" fill="#765B48" />
        <path
          d="M37 41C38.5 42.5 41.5 42.5 43 41"
          stroke="#765B48"
          strokeWidth="2"
          strokeLinecap="round"
        />
      </svg>
    );
  }
  if (type === 'color') {
    return (
      <svg viewBox="0 0 80 64" fill="none" aria-hidden="true" className="w-16 h-13">
        <circle
          cx="26"
          cy="34"
          r="14"
          fill="#F7E6A1"
          stroke="#765B48"
          strokeWidth="2.5"
        />
        <circle
          cx="42"
          cy="26"
          r="14"
          fill="#F6C6AD"
          stroke="#765B48"
          strokeWidth="2.5"
        />
        <circle
          cx="52"
          cy="38"
          r="14"
          fill="#F3D1DC"
          stroke="#765B48"
          strokeWidth="2.5"
        />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 80 64" fill="none" aria-hidden="true" className="w-16 h-13">
      <path
        d="M40 10L44.5 21.5L57 22.8L47.5 31L50.3 43.2L40 36.8L29.7 43.2L32.5 31L23 22.8L35.5 21.5L40 10Z"
        fill="#F3D1DC"
        stroke="#765B48"
        strokeWidth="2.5"
        strokeLinejoin="round"
      />
      <circle cx="17" cy="44" r="5" fill="#F7E6A1" stroke="#765B48" strokeWidth="2.2" />
      <circle cx="62" cy="46" r="4" fill="#F6C6AD" stroke="#765B48" strokeWidth="2.2" />
    </svg>
  );
}

function ProductImage({
  src,
  alt,
  fallbackGradient,
  title,
  aspectClass = 'aspect-square',
  imageClass = 'object-center scale-[1.35] group-hover:scale-[1.42]',
}: {
  src: string;
  alt: string;
  fallbackGradient: string;
  title: string;
  aspectClass?: string;
  imageClass?: string;
}) {
  return (
    <div
      className={`relative mx-auto w-full max-w-[236px] ${aspectClass} overflow-hidden rounded-full bg-gradient-to-br ${fallbackGradient}`}
    >
      <SafeImage
        src={src}
        alt={alt}
        variant="product"
        fallbackTitle={title}
        fallbackGradient={fallbackGradient}
        className={`h-full w-full object-cover transition-transform duration-300 ${imageClass}`}
      />
    </div>
  );
}

const formatKRW = (value: number) => `${value.toLocaleString('ko-KR')}원`;

interface WakppuShell {
  id: string;
  label: string;
  shellFill: string;
  shellShade: string;
  shellRim: string;
  crackTone: string;
  crackFrost: string;
  shardRim: string;
}

interface InnerCore {
  id: string;
  label: string;
  fill: string;
  highlight: string;
  rim: string;
}

const WAKPPU_SHELLS: WakppuShell[] = [
  {
    id: 'butter',
    label: '버터 크림',
    shellFill: '#F7E6A1',
    shellShade: '#E6CF78',
    shellRim: '#765B48',
    crackTone: '#C8A54B',
    crackFrost: 'rgba(255, 253, 238, 0.94)',
    shardRim: '#B8953F',
  },
  {
    id: 'peach',
    label: '소프트 피치',
    shellFill: '#F6C6AD',
    shellShade: '#E6AC8F',
    shellRim: '#765B48',
    crackTone: '#D38564',
    crackFrost: 'rgba(255, 248, 242, 0.94)',
    shardRim: '#BF7455',
  },
  {
    id: 'pink',
    label: '베리요거트',
    shellFill: '#F3D1DC',
    shellShade: '#E2B4C3',
    shellRim: '#765B48',
    crackTone: '#CD89A0',
    crackFrost: 'rgba(255, 246, 250, 0.94)',
    shardRim: '#B7758C',
  },
  {
    id: 'mint',
    label: '민트버터',
    shellFill: '#CDEAE2',
    shellShade: '#AED8CC',
    shellRim: '#765B48',
    crackTone: '#6CA999',
    crackFrost: 'rgba(243, 253, 250, 0.95)',
    shardRim: '#5D9788',
  },
];

const INNER_CORES: InnerCore[] = [
  {
    id: 'berry',
    label: '라즈베리 핑크 코어',
    fill: '#E97D9C',
    highlight: '#FAD0DD',
    rim: '#8C3F56',
  },
  {
    id: 'apricot',
    label: '탠저린 코랄 코어',
    fill: '#F29472',
    highlight: '#FCD4C4',
    rim: '#8A4932',
  },
  {
    id: 'mint',
    label: '민트 소다 코어',
    fill: '#8FD4C1',
    highlight: '#D3F4EB',
    rim: '#3D6E61',
  },
  {
    id: 'lavender',
    label: '라벤더 밀크 코어',
    fill: '#BFA6DF',
    highlight: '#EAE0F7',
    rim: '#5B4675',
  },
  {
    id: 'custard',
    label: '망고 커스터드 코어',
    fill: '#F3C952',
    highlight: '#FCF0C2',
    rim: '#7D601A',
  },
];

// Exclude too-similar core colors for each outer shell so inner color always contrasts strongly
const CONTRAST_CORE_MAP: Record<string, string[]> = {
  butter: ['berry', 'mint', 'lavender', 'apricot'],
  peach: ['mint', 'lavender', 'berry', 'custard'],
  pink: ['mint', 'custard', 'apricot', 'lavender'],
  mint: ['berry', 'apricot', 'lavender', 'custard'],
};

function pickRandomCore(shellId: string): InnerCore {
  const candidates = CONTRAST_CORE_MAP[shellId] ?? INNER_CORES.map((c) => c.id);
  const pickedId = candidates[Math.floor(Math.random() * candidates.length)];
  return INNER_CORES.find((c) => c.id === pickedId) ?? INNER_CORES[0];
}

function rollRandomTargetPresses(): number {
  // 10 to 20 presses randomly (복불복)
  return 10 + Math.floor(Math.random() * 11);
}

interface FractureLine {
  points: { x: number; y: number }[];
}

interface WaxFracture {
  lines: FractureLine[];
  width: number;
  progress: number;
}

interface ClayGroove {
  x1: number;
  y1: number;
  cx: number;
  cy: number;
  x2: number;
  y2: number;
  depth: number;
}

interface WaxShard {
  x: number;
  y: number;
  vx: number;
  vy: number;
  rot: number;
  vrot: number;
  size: number;
  poly: { x: number; y: number }[];
  color: string;
  shade: string;
  rim: string;
  settled: boolean;
  restFrames: number;
  maxRestFrames: number;
  alpha: number;
}

const CLAY_NODE_COUNT = 64;

function WakppuPopPlayground() {
  const [shellId, setShellId] = useState<string>(WAKPPU_SHELLS[0].id);
  const [soundEnabled, setSoundEnabled] = useState(true);
  const [pressCount, setPressCount] = useState(0);
  const [targetCount, setTargetCount] = useState<number>(() => rollRandomTargetPresses());
  const [innerCore, setInnerCore] = useState<InnerCore>(() =>
    pickRandomCore(WAKPPU_SHELLS[0].id)
  );
  const [isBroken, setIsBroken] = useState(false);
  const [brokenTotal, setBrokenTotal] = useState(0);

  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const pressCountRef = useRef(0);
  pressCountRef.current = pressCount;
  const targetCountRef = useRef(targetCount);
  targetCountRef.current = targetCount;

  const activeShell = useMemo(
    () => WAKPPU_SHELLS.find((s) => s.id === shellId) ?? WAKPPU_SHELLS[0],
    [shellId]
  );

  const physRef = useRef({
    nodes: CLAY_NODE_COUNT,
    plasticRadii: new Array(CLAY_NODE_COUNT).fill(1),
    radii: new Array(CLAY_NODE_COUNT).fill(1),
    isDragging: false,
    lastCrackX: 0,
    lastCrackY: 0,
    lastDragX: 0,
    lastDragY: 0,
    lastGrooveX: 0,
    lastGrooveY: 0,
    centerX: 0,
    centerY: 0,
    baseRadius: 96,
    broken: false,
    cracks: [] as WaxFracture[],
    grooves: [] as ClayGroove[],
    shards: [] as WaxShard[],
    shakeFrames: 0,
  });

  const soundEnabledRef = useRef(soundEnabled);
  soundEnabledRef.current = soundEnabled;
  const shellRef = useRef(activeShell);
  shellRef.current = activeShell;
  const coreRef = useRef(innerCore);
  coreRef.current = innerCore;

  // Synthesize crisp brittle wax cracking & shattering sounds
  const playWaxSound = useCallback((kind: 'crack' | 'shatter' | 'coreSquish') => {
    if (!soundEnabledRef.current) return;
    try {
      const AudioContextCtor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!AudioContextCtor) return;
      if (!audioCtxRef.current) {
        audioCtxRef.current = new AudioContextCtor();
      }
      const ctx = audioCtxRef.current;
      if (ctx.state === 'suspended') {
        void ctx.resume().catch(() => {});
      }
      const now = ctx.currentTime;

      const triggerSingleCrack = (offsetSec: number, vol: number, freqCenter: number) => {
        const dur = 0.038;
        const bufLen = Math.floor(ctx.sampleRate * dur);
        const buf = ctx.createBuffer(1, bufLen, ctx.sampleRate);
        const data = buf.getChannelData(0);
        for (let i = 0; i < bufLen; i++) {
          const env = Math.pow(1 - i / bufLen, 2.6);
          // Sharp spikes simulate brittle wax fracturing
          const spike = i % 7 === 0 ? 1.4 : 0.7;
          data[i] = (Math.random() * 2 - 1) * env * spike;
        }
        const src = ctx.createBufferSource();
        src.buffer = buf;

        const hp = ctx.createBiquadFilter();
        hp.type = 'bandpass';
        hp.frequency.setValueAtTime(freqCenter, now + offsetSec);
        hp.Q.setValueAtTime(1.8, now + offsetSec);

        const gain = ctx.createGain();
        gain.gain.setValueAtTime(vol, now + offsetSec);
        gain.gain.exponentialRampToValueAtTime(0.001, now + offsetSec + dur);

        src.connect(hp);
        hp.connect(gain);
        gain.connect(ctx.destination);
        src.start(now + offsetSec);
      };

      if (kind === 'crack') {
        // Double brittle snap ("빠-직!") + faint hollow shell tap
        triggerSingleCrack(0, 0.34, 2900 + Math.random() * 900);
        triggerSingleCrack(0.022, 0.24, 1850 + Math.random() * 700);

        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(95, now + 0.045);
        g.gain.setValueAtTime(0.08, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.05);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.055);
      } else if (kind === 'shatter') {
        // Cascading multi-crack wax shell break ("우드득 빠지직!")
        triggerSingleCrack(0, 0.42, 3400);
        triggerSingleCrack(0.02, 0.36, 2300);
        triggerSingleCrack(0.048, 0.38, 3900);
        triggerSingleCrack(0.078, 0.3, 1900);
        triggerSingleCrack(0.11, 0.25, 2800);

        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(320, now + 0.03);
        osc.frequency.exponentialRampToValueAtTime(140, now + 0.16);
        g.gain.setValueAtTime(0.14, now + 0.03);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.18);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now + 0.03);
        osc.stop(now + 0.19);
      } else {
        // Soft inner squishy core poke after shell broke
        const osc = ctx.createOscillator();
        const g = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(210, now);
        osc.frequency.exponentialRampToValueAtTime(125, now + 0.08);
        g.gain.setValueAtTime(0.1, now);
        g.gain.exponentialRampToValueAtTime(0.001, now + 0.09);
        osc.connect(g);
        g.connect(ctx.destination);
        osc.start(now);
        osc.stop(now + 0.1);
      }
    } catch {
      // Audio skipped safely if blocked
    }
  }, []);

  const createShardPolygon = (size: number) => {
    const verts = 4 + Math.floor(Math.random() * 2);
    const poly: { x: number; y: number }[] = [];
    for (let i = 0; i < verts; i++) {
      const a = (i / verts) * Math.PI * 2 + (Math.random() - 0.5) * 0.4;
      const r = size * (0.65 + Math.random() * 0.5);
      poly.push({ x: Math.cos(a) * r, y: Math.sin(a) * r });
    }
    return poly;
  };

  const spawnWaxChips = useCallback(
    (originX: number, originY: number, count: number, speedScale: number) => {
      const p = physRef.current;
      const shell = shellRef.current;
      for (let i = 0; i < count; i++) {
        const ang =
          Math.atan2(originY - p.centerY, originX - p.centerX) +
          (Math.random() - 0.5) * 1.9;
        const spd = (2.2 + Math.random() * 5.2) * speedScale;
        const size = 4 + Math.random() * (speedScale > 1.2 ? 12 : 6);
        p.shards.push({
          x: originX,
          y: originY,
          vx: Math.cos(ang) * spd,
          vy: Math.sin(ang) * spd - 2.6,
          rot: Math.random() * Math.PI * 2,
          vrot: (Math.random() - 0.5) * 0.28,
          size,
          poly: createShardPolygon(size),
          color: shell.shellFill,
          shade: shell.shellShade,
          rim: shell.shardRim,
          settled: false,
          restFrames: 0,
          maxRestFrames: 140 + Math.floor(Math.random() * 90),
          alpha: 1,
        });
      }
    },
    []
  );

  // Permanently deform plastic contour like dense clay/wax — never bounces back
  const deformPlasticClay = useCallback(
    (clientX: number, clientY: number, intensity: number, recordGroove: boolean) => {
      const p = physRef.current;
      const dx = clientX - p.centerX;
      const dy = clientY - p.centerY;
      const dist = Math.hypot(dx, dy);
      const angle = Math.atan2(dy, dx);
      const normDist = Math.min(1.15, dist / Math.max(1, p.baseRadius));

      // Stronger indentation when pressing near/on the contour, softer broad squash near center
      const edgeFocus = 0.45 + Math.min(1, normDist) * 0.55;
      const pushDepth = intensity * edgeFocus;
      const spreadSigma = normDist < 0.35 ? 0.52 : 0.24;

      for (let i = 0; i < p.nodes; i++) {
        const theta = (i / p.nodes) * Math.PI * 2;
        let diff = theta - angle;
        while (diff > Math.PI) diff -= Math.PI * 2;
        while (diff < -Math.PI) diff += Math.PI * 2;

        const indent = Math.exp(-(diff * diff) / spreadSigma);
        const sideBulge = Math.exp(-Math.pow(Math.abs(diff) - Math.PI * 0.48, 2) / 0.42);
        const nextVal = p.plasticRadii[i] - indent * pushDepth + sideBulge * (pushDepth * 0.2);
        p.plasticRadii[i] = Math.max(0.46, Math.min(1.18, nextVal));
      }

      // Lightly relax sharpest single-node kinks while preserving permanent overall shape
      const smoothed = [...p.plasticRadii];
      for (let i = 0; i < p.nodes; i++) {
        const prev = p.plasticRadii[(i - 1 + p.nodes) % p.nodes];
        const next = p.plasticRadii[(i + 1) % p.nodes];
        smoothed[i] = p.plasticRadii[i] * 0.86 + (prev + next) * 0.07;
      }
      p.plasticRadii = smoothed;

      // Subtle permanent clay crease/thumb-groove on the face (arc-less curved ridge, no circles)
      if (recordGroove && normDist < 0.86) {
        const rx = dx / Math.max(1, p.baseRadius);
        const ry = dy / Math.max(1, p.baseRadius);
        const perp = angle + Math.PI / 2;
        const span = 0.14 + Math.random() * 0.08;
        const curvePull = 0.055;
        p.grooves.push({
          x1: rx - Math.cos(perp) * span,
          y1: ry - Math.sin(perp) * span,
          cx: rx + Math.cos(angle) * curvePull,
          cy: ry + Math.sin(angle) * curvePull,
          x2: rx + Math.cos(perp) * span,
          y2: ry + Math.sin(perp) * span,
          depth: Math.min(1, intensity * 6),
        });
        if (p.grooves.length > 26) {
          p.grooves.shift();
        }
      }
    },
    []
  );

  const addCrackAt = useCallback((relX: number, relY: number, progressRatio: number) => {
    const p = physRef.current;
    const normDist = Math.hypot(relX, relY);
    const sx = normDist > 0.78 ? (relX / normDist) * 0.72 : relX;
    const sy = normDist > 0.78 ? (relY / normDist) * 0.72 : relY;

    const rayCount = 3 + (progressRatio > 0.5 ? 1 : 0);
    const baseAngle = Math.atan2(-sy, -sx) + (Math.random() - 0.5) * 0.9;
    const lines: FractureLine[] = [];
    const jointTips: { x: number; y: number }[] = [];

    for (let r = 0; r < rayCount; r++) {
      let curX = sx;
      let curY = sy;
      let curAng =
        baseAngle +
        (r - (rayCount - 1) / 2) * (0.85 + Math.random() * 0.45) +
        (Math.random() - 0.5) * 0.25;
      const pts: { x: number; y: number }[] = [{ x: curX, y: curY }];
      const segs = 2 + Math.floor(Math.random() * 2 + progressRatio * 1.4);

      for (let s = 0; s < segs; s++) {
        const len = 0.08 + Math.random() * (0.09 + progressRatio * 0.05);
        curAng += (Math.random() > 0.5 ? 1 : -1) * (0.35 + Math.random() * 0.45);
        curX += Math.cos(curAng) * len;
        curY += Math.sin(curAng) * len;
        if (Math.hypot(curX, curY) > 0.92) break;
        pts.push({ x: curX, y: curY });
        if (s === 0) {
          jointTips.push({ x: curX, y: curY });
        }
      }

      if (pts.length > 1) {
        lines.push({ points: pts });
      }
    }

    // Connect two nearby first kinks with a crisp angular facet seam for ceramic/wax plate look
    if (jointTips.length >= 2 && Math.random() < 0.75) {
      lines.push({ points: [jointTips[0], jointTips[1]] });
    }

    p.cracks.push({
      lines,
      width: 1.3 + progressRatio * 1.15,
      progress: progressRatio,
    });
  }, []);

  const resetBall = useCallback((nextShellId?: string) => {
    const activeId = nextShellId ?? shellRef.current.id;
    const newCore = pickRandomCore(activeId);
    const newTarget = rollRandomTargetPresses();

    const p = physRef.current;
    p.plasticRadii.fill(1);
    p.radii.fill(1);
    p.isDragging = false;
    p.broken = false;
    p.cracks = [];
    p.grooves = [];
    p.shards = [];
    p.shakeFrames = 0;

    pressCountRef.current = 0;
    targetCountRef.current = newTarget;
    setInnerCore(newCore);
    setTargetCount(newTarget);
    setPressCount(0);
    setIsBroken(false);
  }, []);

  const handleShellBreak = useCallback(() => {
    const p = physRef.current;
    p.broken = true;
    p.shakeFrames = 14;
    p.grooves = [];
    // Soften outer shell dent slightly onto the newly exposed dense inner core, keeping permanent mold
    for (let i = 0; i < p.nodes; i++) {
      p.plasticRadii[i] = 1 + (p.plasticRadii[i] - 1) * 0.45;
    }
    setIsBroken(true);
    setBrokenTotal((prev) => prev + 1);
    playWaxSound('shatter');

    // Scatter varied outer wax shell shards that fall and pile along the bottom
    for (let i = 0; i < 28; i++) {
      const ang = (i / 28) * Math.PI * 2 + (Math.random() - 0.5) * 0.35;
      const sx = p.centerX + Math.cos(ang) * (p.baseRadius * (0.4 + Math.random() * 0.35));
      const sy = p.centerY + Math.sin(ang) * (p.baseRadius * (0.4 + Math.random() * 0.35));
      spawnWaxChips(sx, sy, 1, i % 3 === 0 ? 1.65 : 1.15);
    }
  }, [playWaxSound, spawnWaxChips]);

  const applyPressAt = useCallback(
    (clientX: number, clientY: number, isNewTap: boolean) => {
      const p = physRef.current;
      const dx = clientX - p.centerX;
      const dy = clientY - p.centerY;
      const angle = Math.atan2(dy, dx);

      const shouldRecordGroove =
        isNewTap || Math.hypot(clientX - p.lastGrooveX, clientY - p.lastGrooveY) >= 16;
      if (shouldRecordGroove) {
        p.lastGrooveX = clientX;
        p.lastGrooveY = clientY;
      }

      deformPlasticClay(clientX, clientY, isNewTap ? 0.135 : 0.055, shouldRecordGroove);

      if (isNewTap) {
        p.shakeFrames = 5;
      }

      if (p.broken) {
        if (isNewTap) {
          playWaxSound('coreSquish');
        }
        return;
      }

      const distMovedSinceCrack = Math.hypot(clientX - p.lastCrackX, clientY - p.lastCrackY);
      if (!isNewTap && distMovedSinceCrack < 30) {
        return;
      }

      p.lastCrackX = clientX;
      p.lastCrackY = clientY;

      const nextCount = pressCountRef.current + 1;
      const target = targetCountRef.current;
      const ratio = Math.min(1, nextCount / target);
      pressCountRef.current = nextCount;
      setPressCount(nextCount);

      if (nextCount >= target) {
        handleShellBreak();
        return;
      }

      playWaxSound('crack');

      // Normalize coordinates relative to ball center for angular wax crack placement
      const clampedDist = Math.min(Math.hypot(dx, dy), p.baseRadius * 0.8);
      const relX = (Math.cos(angle) * clampedDist) / p.baseRadius;
      const relY = (Math.sin(angle) * clampedDist) / p.baseRadius;
      addCrackAt(relX, relY, ratio);

      // Chip small frosted wax flakes from the pressed spot
      const chipOriginX = p.centerX + relX * p.baseRadius;
      const chipOriginY = p.centerY + relY * p.baseRadius;
      spawnWaxChips(chipOriginX, chipOriginY, 4 + Math.floor(ratio * 4), 0.9);
    },
    [addCrackAt, deformPlasticClay, handleShellBreak, playWaxSound, spawnWaxChips]
  );

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    let rafId = 0;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.max(1, Math.floor(rect.width * dpr));
      canvas.height = Math.max(1, Math.floor(rect.height * dpr));
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      physRef.current.centerX = rect.width / 2;
      physRef.current.centerY = rect.height * 0.5;
      physRef.current.baseRadius = Math.min(rect.width * 0.24, rect.height * 0.34, 102);
    };

    resize();
    window.addEventListener('resize', resize);
    window.addEventListener('orientationchange', resize);

    const step = () => {
      const rect = canvas.getBoundingClientRect();
      const w = rect.width;
      const h = rect.height;
      const p = physRef.current;
      const shell = shellRef.current;
      const core = coreRef.current;

      ctx.clearRect(0, 0, w, h);

      // Brief subtle micro-jolt on initial press (zero contour bounce-back)
      let shakeX = 0;
      let shakeY = 0;
      if (p.shakeFrames > 0) {
        p.shakeFrames -= 1;
        shakeX = (Math.random() - 0.5) * p.shakeFrames * 0.65;
        shakeY = (Math.random() - 0.5) * p.shakeFrames * 0.65;
      }

      const cx = p.centerX + shakeX;
      const cy = p.centerY + shakeY;
      const floorY = p.centerY + p.baseRadius * 0.96;

      // Tray ground shadow
      ctx.save();
      ctx.beginPath();
      ctx.ellipse(
        p.centerX,
        floorY,
        p.baseRadius * (p.broken ? 0.92 : 1.02),
        13,
        0,
        0,
        Math.PI * 2
      );
      ctx.fillStyle = 'rgba(118, 91, 72, 0.13)';
      ctx.fill();
      ctx.restore();

      // Monotonic plastic tracking toward permanent deformed contour (NO elastic bounce or recovery)
      for (let i = 0; i < p.nodes; i++) {
        p.radii[i] += (p.plasticRadii[i] - p.radii[i]) * 0.42;
      }

      if (!p.broken) {
        // Build permanently deformed outer wax shell path
        const pts: { x: number; y: number }[] = [];
        for (let i = 0; i < p.nodes; i++) {
          const theta = (i / p.nodes) * Math.PI * 2;
          const r = p.baseRadius * p.radii[i];
          pts.push({
            x: cx + Math.cos(theta) * r,
            y: cy + Math.sin(theta) * r,
          });
        }

        const buildContourPath = () => {
          ctx.beginPath();
          for (let i = 0; i < pts.length; i++) {
            const curr = pts[i];
            const next = pts[(i + 1) % pts.length];
            const mx = (curr.x + next.x) * 0.5;
            const my = (curr.y + next.y) * 0.5;
            if (i === 0) {
              const prev = pts[pts.length - 1];
              ctx.moveTo((prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
            }
            ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
          }
          ctx.closePath();
        };

        ctx.save();
        buildContourPath();

        // Dense clay-wax matte gradient fill
        const grad = ctx.createRadialGradient(
          cx - p.baseRadius * 0.3,
          cy - p.baseRadius * 0.32,
          p.baseRadius * 0.15,
          cx,
          cy,
          p.baseRadius * 1.05
        );
        grad.addColorStop(0, '#FFFFFF');
        grad.addColorStop(0.18, shell.shellFill);
        grad.addColorStop(1, shell.shellShade);
        ctx.fillStyle = grad;
        ctx.fill();

        // Clip inside deformed clay/wax shell
        ctx.save();
        ctx.clip();

        // Sculpted 3D inner contour bevel shadow so every permanent dent shows clay depth
        ctx.save();
        ctx.translate(3, 4);
        buildContourPath();
        ctx.lineWidth = 8;
        ctx.strokeStyle = shell.shellShade;
        ctx.globalAlpha = 0.42;
        ctx.stroke();
        ctx.restore();

        // Soft upper wax sheen
        ctx.fillStyle = 'rgba(255,255,255,0.28)';
        ctx.beginPath();
        ctx.ellipse(
          cx - p.baseRadius * 0.34,
          cy - p.baseRadius * 0.36,
          p.baseRadius * 0.22,
          p.baseRadius * 0.11,
          -0.55,
          0,
          Math.PI * 2
        );
        ctx.fill();

        // Draw permanent pressed clay crease grooves (sculpted curves, no circular stamps)
        for (const g of p.grooves) {
          const x1 = cx + g.x1 * p.baseRadius;
          const y1 = cy + g.y1 * p.baseRadius;
          const gcx = cx + g.cx * p.baseRadius;
          const gcy = cy + g.cy * p.baseRadius;
          const x2 = cx + g.x2 * p.baseRadius;
          const y2 = cy + g.y2 * p.baseRadius;

          ctx.save();
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.quadraticCurveTo(gcx, gcy, x2, y2);
          ctx.strokeStyle = shell.shellShade;
          ctx.globalAlpha = 0.52 * g.depth;
          ctx.lineWidth = 4.5;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x1 + 1.5, y1 + 1.5);
          ctx.quadraticCurveTo(gcx + 1.5, gcy + 1.5, x2 + 1.5, y2 + 1.5);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.5)';
          ctx.globalAlpha = 0.7 * g.depth;
          ctx.lineWidth = 1.6;
          ctx.stroke();
          ctx.restore();
        }

        // Draw crisp angular wax-glaze fracture lines harmonized with the ball's color (zero circles)
        for (const fracture of p.cracks) {
          const strokeFracture = (
            strokeStyle: string,
            lineWidth: number,
            offsetX: number,
            offsetY: number,
            alpha: number
          ) => {
            ctx.save();
            ctx.globalAlpha = alpha;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'bevel';
            ctx.strokeStyle = strokeStyle;
            ctx.lineWidth = lineWidth;

            for (const line of fracture.lines) {
              ctx.beginPath();
              line.points.forEach((pt, idx) => {
                const px = cx + pt.x * p.baseRadius + offsetX;
                const py = cy + pt.y * p.baseRadius + offsetY;
                if (idx === 0) ctx.moveTo(px, py);
                else ctx.lineTo(px, py);
              });
              ctx.stroke();
            }
            ctx.restore();
          };

          // Crisp highlight edge catch on one side + harmonious wax crack hairline
          strokeFracture(shell.crackFrost, fracture.width + 0.9, 0.9, 0.9, 0.9);
          strokeFracture(shell.crackTone, fracture.width, 0, 0, 0.95);

          // Thin sliver of contrasting core color strictly inside deeper fracture seams
          if (fracture.progress > 0.48) {
            strokeFracture(core.fill, Math.max(0.85, fracture.width * 0.42), 0, 0, 0.58);
          }
        }

        ctx.restore();

        // Outer wax border
        buildContourPath();
        ctx.lineWidth = 2.6;
        ctx.strokeStyle = shell.shellRim;
        ctx.stroke();
        ctx.restore();
      } else {
        // Broken state: Reveal the contrasting dense-clay inner core (also holds permanent dents!)
        const coreRadius = p.baseRadius * 0.78;
        const corePts: { x: number; y: number }[] = [];
        for (let i = 0; i < p.nodes; i++) {
          const theta = (i / p.nodes) * Math.PI * 2;
          const r = coreRadius * p.radii[i];
          corePts.push({
            x: cx + Math.cos(theta) * r,
            y: cy + Math.sin(theta) * r + 6,
          });
        }

        const buildCorePath = () => {
          ctx.beginPath();
          for (let i = 0; i < corePts.length; i++) {
            const curr = corePts[i];
            const next = corePts[(i + 1) % corePts.length];
            const mx = (curr.x + next.x) * 0.5;
            const my = (curr.y + next.y) * 0.5;
            if (i === 0) {
              const prev = corePts[corePts.length - 1];
              ctx.moveTo((prev.x + curr.x) * 0.5, (prev.y + curr.y) * 0.5);
            }
            ctx.quadraticCurveTo(curr.x, curr.y, mx, my);
          }
          ctx.closePath();
        };

        ctx.save();
        buildCorePath();

        const coreGrad = ctx.createRadialGradient(
          cx - coreRadius * 0.3,
          cy - coreRadius * 0.3,
          coreRadius * 0.1,
          cx,
          cy + 6,
          coreRadius
        );
        coreGrad.addColorStop(0, core.highlight);
        coreGrad.addColorStop(0.55, core.fill);
        coreGrad.addColorStop(1, core.fill);
        ctx.fillStyle = coreGrad;
        ctx.fill();

        ctx.save();
        ctx.clip();

        // Sculpted clay grooves on the exposed inner core too (no circles)
        for (const g of p.grooves) {
          const x1 = cx + g.x1 * coreRadius;
          const y1 = cy + g.y1 * coreRadius + 6;
          const gcx = cx + g.cx * coreRadius;
          const gcy = cy + g.cy * coreRadius + 6;
          const x2 = cx + g.x2 * coreRadius;
          const y2 = cy + g.y2 * coreRadius + 6;

          ctx.save();
          ctx.lineCap = 'round';
          ctx.beginPath();
          ctx.moveTo(x1, y1);
          ctx.quadraticCurveTo(gcx, gcy, x2, y2);
          ctx.strokeStyle = core.rim;
          ctx.globalAlpha = 0.25 * g.depth;
          ctx.lineWidth = 4;
          ctx.stroke();

          ctx.beginPath();
          ctx.moveTo(x1 + 1.4, y1 + 1.4);
          ctx.quadraticCurveTo(gcx + 1.4, gcy + 1.4, x2 + 1.4, y2 + 1.4);
          ctx.strokeStyle = core.highlight;
          ctx.globalAlpha = 0.65 * g.depth;
          ctx.lineWidth = 1.5;
          ctx.stroke();
          ctx.restore();
        }

        // Glossy jelly shine on revealed core
        ctx.beginPath();
        ctx.ellipse(
          cx - coreRadius * 0.32,
          cy - coreRadius * 0.28 + 6,
          coreRadius * 0.24,
          coreRadius * 0.12,
          -0.5,
          0,
          Math.PI * 2
        );
        ctx.fillStyle = 'rgba(255, 255, 255, 0.72)';
        ctx.fill();
        ctx.restore();

        buildCorePath();
        ctx.lineWidth = 2.4;
        ctx.strokeStyle = core.rim;
        ctx.stroke();
        ctx.restore();
      }

      // Draw & update flying, piled-up, and fading wax shell debris at canvas bottom
      const bottomEdgeY = h - 10;
      for (let i = 0; i < p.shards.length; i++) {
        const s = p.shards[i];

        if (!s.settled) {
          s.vy += 0.38;
          s.x += s.vx;
          s.y += s.vy;
          s.rot += s.vrot;

          if (s.x < 18) {
            s.x = 18;
            s.vx = Math.abs(s.vx) * 0.55;
          } else if (s.x > w - 18) {
            s.x = w - 18;
            s.vx = -Math.abs(s.vx) * 0.55;
          }

          // Compute stacking floor height over already-settled shards nearby
          let targetFloor = bottomEdgeY - s.size * 0.35;
          for (let j = 0; j < p.shards.length; j++) {
            if (i === j) continue;
            const other = p.shards[j];
            if (!other.settled || other.alpha < 0.35) continue;
            if (Math.abs(other.x - s.x) < (other.size + s.size) * 0.72) {
              const stackY = other.y - (other.size + s.size) * 0.28;
              if (stackY < targetFloor && stackY > bottomEdgeY - 48) {
                targetFloor = stackY;
              }
            }
          }

          if (s.y >= targetFloor) {
            s.y = targetFloor;
            s.vy *= -0.28;
            s.vx *= 0.68;
            s.vrot *= 0.55;
            if (Math.abs(s.vy) < 1.05 && Math.abs(s.vx) < 0.65) {
              s.settled = true;
              s.vx = 0;
              s.vy = 0;
            }
          }
        } else {
          s.restFrames += 1;
          if (s.restFrames > s.maxRestFrames) {
            s.alpha -= 0.014;
          }
        }

        if (s.alpha <= 0.01) {
          p.shards.splice(i, 1);
          i -= 1;
          continue;
        }

        ctx.save();
        ctx.globalAlpha = Math.max(0, s.alpha);

        // Soft bevel thickness shadow underneath each wax piece for tactile depth
        ctx.save();
        ctx.translate(s.x + 1.5, s.y + 2.4);
        ctx.rotate(s.rot);
        ctx.beginPath();
        s.poly.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = s.shade;
        ctx.fill();
        ctx.restore();

        // Main wax shard face + matte edge highlight
        ctx.translate(s.x, s.y);
        ctx.rotate(s.rot);
        ctx.beginPath();
        s.poly.forEach((pt, idx) => {
          if (idx === 0) ctx.moveTo(pt.x, pt.y);
          else ctx.lineTo(pt.x, pt.y);
        });
        ctx.closePath();
        ctx.fillStyle = s.color;
        ctx.fill();
        ctx.strokeStyle = s.rim;
        ctx.lineWidth = 1.4;
        ctx.stroke();

        // Crisp wax highlight along top facet
        if (s.poly.length >= 2) {
          ctx.beginPath();
          ctx.moveTo(s.poly[0].x * 0.72, s.poly[0].y * 0.72);
          ctx.lineTo(s.poly[1].x * 0.72, s.poly[1].y * 0.72);
          ctx.strokeStyle = 'rgba(255, 255, 255, 0.82)';
          ctx.lineWidth = 1.6;
          ctx.lineCap = 'round';
          ctx.stroke();
        }
        ctx.restore();
      }

      rafId = window.requestAnimationFrame(step);
    };

    rafId = window.requestAnimationFrame(step);
    return () => {
      window.cancelAnimationFrame(rafId);
      window.removeEventListener('resize', resize);
      window.removeEventListener('orientationchange', resize);
    };
  }, []);

  const handlePointerDown = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;
    physRef.current.isDragging = true;
    physRef.current.lastDragX = x;
    physRef.current.lastDragY = y;
    applyPressAt(x, y, true);
    try {
      if (typeof e.currentTarget.setPointerCapture === 'function') {
        e.currentTarget.setPointerCapture(e.pointerId);
      }
    } catch {
      // Ignore pointer capture errors on Safari / older mobile browsers
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLCanvasElement>) => {
    const p = physRef.current;
    if (!p.isDragging) return;
    const canvas = canvasRef.current;
    if (!canvas) return;
    const rect = canvas.getBoundingClientRect();
    const x = e.clientX - rect.left;
    const y = e.clientY - rect.top;

    if (Math.hypot(x - p.lastDragX, y - p.lastDragY) < 4) return;
    p.lastDragX = x;
    p.lastDragY = y;
    applyPressAt(x, y, false);
  };

  const handlePointerUp = () => {
    physRef.current.isDragging = false;
  };


  const stageLabel = useMemo(() => {
    if (isBroken) {
      return `짜잔! ${activeShell.label} 속에서 "${innerCore.label}"가 나왔어요!`;
    }
    if (pressCount === 0) {
      return '원하는 곳을 누르거나 드래그해 묵직한 자국과 왁스 금을 내 보세요!';
    }
    const ratio = pressCount / targetCount;
    if (ratio < 0.35) {
      return '누른 모양 그대로 파이면서 미세한 왁스 금이 생겼어요!';
    }
    if (ratio < 0.72) {
      return '갈라진 왁스 틈 사이로 은은한 속 색상이 비치기 시작했어요!';
    }
    return '금방이라도 왁스 껍질이 완전히 깨질 것 같아요!';
  }, [activeShell.label, innerCore.label, isBroken, pressCount, targetCount]);

  return (
    <div className="mt-14 md:mt-16 w-full max-w-full overflow-hidden rounded-[24px] border border-[#765B48]/18 bg-[#F6C6AD]/25 p-4 md:p-7 lg:p-10">
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-center">
        <div className="min-w-0">
          <h3 className="font-display text-[clamp(1.5rem,2.5vw,2.05rem)] leading-[1.3] text-[#553F30] break-keep">
            이거 멈추는 법 아는 사람?
          </h3>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSoundEnabled((prev) => !prev)}
            aria-label={soundEnabled ? '효과음 끄기' : '효과음 켜기'}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[16px] border border-[#765B48]/20 bg-[#FFF9EB] px-4 py-2 text-sm sm:text-xs font-medium text-[#553F30] hover:bg-[#F7E6A1] transition-colors whitespace-nowrap cursor-pointer"
          >
            {soundEnabled ? (
              <Volume2 className="h-4 w-4" />
            ) : (
              <VolumeX className="h-4 w-4" />
            )}
            <span>{soundEnabled ? '소리 켜짐' : '소리 꺼짐'}</span>
          </button>

          <button
            type="button"
            onClick={() => resetBall()}
            className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[16px] border border-[#765B48]/20 bg-[#FFF9EB] px-4 py-2 text-sm sm:text-xs font-medium text-[#553F30] hover:bg-[#F7E6A1] transition-colors whitespace-nowrap cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>새 왁뿌볼 꺼내기</span>
          </button>
        </div>
      </div>

      {/* Outer Wax Shell Selector */}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-4">
        <div
          className="flex flex-wrap items-center gap-2"
          role="group"
          aria-label="겉면 왁스 색상 선택"
        >
          {WAKPPU_SHELLS.map((item) => {
            const active = item.id === shellId;
            return (
              <button
                key={item.id}
                type="button"
                onClick={() => {
                  setShellId(item.id);
                  resetBall(item.id);
                }}
                className={`inline-flex min-h-[44px] items-center gap-2 rounded-[14px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  active
                    ? 'bg-[#765B48] text-[#FFF9EB]'
                    : 'bg-[#FFF9EB] text-[#765B48] border border-[#765B48]/18 hover:bg-[#F7E6A1]/60'
                }`}
              >
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: item.shellFill }}
                  className="h-3 w-3 rounded-full border border-[#765B48]/40"
                />
                <span>{item.label}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-3 sm:gap-4 text-sm text-[#553F30]">
          <span>
            누른 횟수:{' '}
            <strong className="tabular-nums font-bold">{pressCount}회</strong>
          </span>
          <span aria-hidden="true" className="text-[#7E624D]">
            ·
          </span>
          <span>
            깬 개수:{' '}
            <strong className="tabular-nums font-bold">{brokenTotal}개</strong>
          </span>
        </div>
      </div>

      {/* Interactive Wax Crack Canvas Tray */}
      <div className="relative mt-5 w-full max-w-full overflow-hidden rounded-[22px] border border-[#765B48]/18 bg-[#FFF9EB]">
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-[#765B48]/10 px-4 sm:px-5 py-3">
          <span className="min-w-0 text-sm font-medium text-[#553F30] break-keep">
            {stageLabel}
          </span>
          <div className="flex items-center gap-2 text-xs sm:text-sm text-[#7E624D]">
            <span>속 색상:</span>
            {isBroken ? (
              <span className="inline-flex items-center gap-1.5 font-semibold text-[#553F30]">
                <span
                  aria-hidden="true"
                  style={{ backgroundColor: innerCore.fill }}
                  className="h-3 w-3 rounded-full border border-[#765B48]/30"
                />
                {innerCore.label}
              </span>
            ) : (
              <span className="font-semibold text-[#765B48]">??? (깨면 공개)</span>
            )}
          </div>
        </div>

        <div className="relative h-[280px] md:h-[340px] lg:h-[380px] w-full max-w-full select-none overflow-hidden">
          <canvas
            ref={canvasRef}
            onPointerDown={handlePointerDown}
            onPointerMove={handlePointerMove}
            onPointerUp={handlePointerUp}
            onPointerCancel={handlePointerUp}
            className="block h-full w-full max-w-full touch-none cursor-pointer"
          />

          {isBroken && (
            <div className="pointer-events-none absolute bottom-3 left-1/2 w-[calc(100%-1.5rem)] max-w-lg -translate-x-1/2 px-2 text-center">
              <div className="pointer-events-auto inline-flex flex-wrap items-center justify-center gap-2.5 rounded-[18px] border border-[#765B48]/20 bg-[#FFF9EB]/95 px-4 py-2.5 shadow-sm">
                <span className="text-xs sm:text-sm font-semibold text-[#553F30] break-keep">
                  <span className="tabular-nums">{pressCount}번</span> 만에{' '}
                  {innerCore.label} 등장! (말랑한 속살도 눌러 보세요)
                </span>
                <button
                  type="button"
                  onClick={() => resetBall()}
                  className="min-h-[44px] rounded-[12px] bg-[#F7E6A1] px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] border border-[#765B48]/25 hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors whitespace-nowrap cursor-pointer"
                >
                  새 복불복 도전
                </button>
              </div>
            </div>
          )}
        </div>

      </div>
    </div>
  );
}

const WISHLIST_STORAGE_KEY = 'mellow_play_wishlist_v1';
const CART_STORAGE_KEY = 'mallang_cart_v1';

function formatKoreanPhoneInput(raw: string): string {
  const digits = raw.replace(/\D/g, '').slice(0, 11);
  if (digits.startsWith('02')) {
    if (digits.length <= 2) return digits;
    if (digits.length <= 5) return `${digits.slice(0, 2)}-${digits.slice(2)}`;
    if (digits.length <= 9) {
      return `${digits.slice(0, 2)}-${digits.slice(2, digits.length - 4)}-${digits.slice(-4)}`;
    }
    return `${digits.slice(0, 2)}-${digits.slice(2, 6)}-${digits.slice(6, 10)}`;
  }
  if (digits.length <= 3) return digits;
  if (digits.length <= 7) return `${digits.slice(0, 3)}-${digits.slice(3)}`;
  if (digits.length <= 10) {
    return `${digits.slice(0, 3)}-${digits.slice(3, 6)}-${digits.slice(6)}`;
  }
  return `${digits.slice(0, 3)}-${digits.slice(3, 7)}-${digits.slice(7, 11)}`;
}

function loadInitialCart(): CartItem[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CART_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const catalogMap = new Map<string, Product>(
      [...PRODUCTS, ...CARE_ADDON_PRODUCTS].map((p) => [p.id, p])
    );
    const restored: CartItem[] = [];
    for (const entry of parsed.slice(0, 30)) {
      if (!entry || typeof entry !== 'object') continue;
      const qty = Math.min(99, Math.max(1, Math.floor(Number(entry.quantity) || 0)));
      const p = entry.product;
      if (!qty || !p || typeof p !== 'object' || typeof p.id !== 'string') continue;
      const known = catalogMap.get(p.id);
      if (known) {
        restored.push({ product: known, quantity: qty });
      } else if (
        typeof p.name === 'string' &&
        typeof p.price === 'number' &&
        p.price >= 0
      ) {
        const isCustomSet =
          p.id.startsWith('custom-set-') || p.id.startsWith('custom-diy-');
        restored.push({
          product: {
            ...(p as Product),
            image: isCustomSet ? PRODUCT_IMAGES.setCustomDiy : p.image,
          },
          quantity: qty,
        });
      }
    }
    return restored;
  } catch {
    return [];
  }
}

export default function App() {
  const [selectedCategory, setSelectedCategory] = useState<ProductCategory>('all');
  const [collectionAnchor, setCollectionAnchor] = useState<ProductCategory>('all');
  const [selectedMoodId, setSelectedMoodId] = useState<string>(MOOD_OPTIONS[0].id);
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);
  const [hamburgerProductOpen, setHamburgerProductOpen] = useState(false);
  const [categoryModalOpen, setCategoryModalOpen] = useState(false);
  const [reviewsModalOpen, setReviewsModalOpen] = useState(false);
  const [reviewFilter, setReviewFilter] = useState<'all' | 'slime' | 'wakppu' | 'set'>('all');
  const [dbReviews, setDbReviews] = useState<ReviewItem[]>([]);
  const [reviewFormOpen, setReviewFormOpen] = useState(false);
  const [editingReviewId, setEditingReviewId] = useState<string | null>(null);
  const [reviewProductId, setReviewProductId] = useState<string>(PRODUCTS[0].id);
  const [reviewRatingStars, setReviewRatingStars] = useState<number>(5);
  const [reviewAuthor, setReviewAuthor] = useState<string>('');
  const [reviewRole, setReviewRole] = useState<string>('힐링용 구매');
  const [reviewQuote, setReviewQuote] = useState<string>('');
  const [reviewSubmitting, setReviewSubmitting] = useState(false);
  const [reviewFormError, setReviewFormError] = useState<string | null>(null);
  const [confirmDeleteReviewId, setConfirmDeleteReviewId] = useState<string | null>(null);
  const [deletingReviewId, setDeletingReviewId] = useState<string | null>(null);
  const [faqCategory, setFaqCategory] = useState<FaqCategory>('slime');
  const [openFaqId, setOpenFaqId] = useState<string | null>(null);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [customSetIds, setCustomSetIds] = useState<
    [string | null, string | null, string | null]
  >([null, null, null]);
  const [activeCustomSlot, setActiveCustomSlot] = useState<0 | 1 | 2>(0);
  const [detailTab, setDetailTab] = useState<'detail' | 'guide' | 'reviews'>('detail');
  const [slimeCareMode, setSlimeCareMode] = useState<'melted' | 'hard'>('melted');
  const [detailQty, setDetailQty] = useState<number>(1);
  const [detailImageIdx, setDetailImageIdx] = useState<number>(0);
  const detailModalBodyRef = useRef<HTMLDivElement | null>(null);
  const [cartOpen, setCartOpen] = useState(false);
  const [wishlistOpen, setWishlistOpen] = useState(false);
  const [guestWishlistIds, setGuestWishlistIds] = useState<string[]>([]);
  const [cloudWishlistIds, setCloudWishlistIds] = useState<string[]>([]);
  const [drawerTab, setDrawerTab] = useState<'cart' | 'orders'>('cart');
  const [cart, setCart] = useState<CartItem[]>(loadInitialCart);
  const [confirmClearCart, setConfirmClearCart] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  const [customerName, setCustomerName] = useState('');
  const [customerPhone, setCustomerPhone] = useState('');
  const [customerAddress, setCustomerAddress] = useState('');
  const [deliveryMemo, setDeliveryMemo] = useState('');
  const [pointsToUse, setPointsToUse] = useState<number>(0);
  const [guestOrderPin, setGuestOrderPin] = useState('');
  const [checkoutMode, setCheckoutMode] = useState<'member' | 'guest'>('member');
  const [paymentMethod, setPaymentMethod] = useState<PaymentMethod>('카카오페이');
  const [orderError, setOrderError] = useState<string | null>(null);

  const [user, setUser] = useState<User | null>(null);
  const [authReady, setAuthReady] = useState(false);
  const [userProfile, setUserProfile] = useState<UserProfileRecord | null>(null);
  const [authModalOpen, setAuthModalOpen] = useState(false);
  const [authLoading, setAuthLoading] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);

  const [profileName, setProfileName] = useState('');
  const [profilePhone, setProfilePhone] = useState('');
  const [profileAddress, setProfileAddress] = useState('');
  const [profileSaving, setProfileSaving] = useState(false);
  const [personalInfoUnlocked, setPersonalInfoUnlocked] = useState(false);
  const [reauthLoading, setReauthLoading] = useState(false);
  const [reauthError, setReauthError] = useState<string | null>(null);

  const [onboardingModalOpen, setOnboardingModalOpen] = useState(false);
  const [onboardingName, setOnboardingName] = useState('');
  const [onboardingPhone, setOnboardingPhone] = useState('');
  const [onboardingAddress, setOnboardingAddress] = useState('');
  const [onboardingTermsAgreed, setOnboardingTermsAgreed] = useState(false);
  const [onboardingPrivacyAgreed, setOnboardingPrivacyAgreed] = useState(false);
  const [onboardingMarketingAgreed, setOnboardingMarketingAgreed] = useState(false);
  const [onboardingExpandedDoc, setOnboardingExpandedDoc] = useState<'terms' | 'privacy' | null>(null);
  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const [onboardingCelebrationPoints, setOnboardingCelebrationPoints] = useState<number | null>(null);

  const [guestOrders, setGuestOrders] = useState<OrderRecord[]>([]);
  const [activeGuestLookupKey, setActiveGuestLookupKey] = useState<string | null>(null);
  const [activeGuestPhoneLabel, setActiveGuestPhoneLabel] = useState<string>('');
  const [guestLookupPhone, setGuestLookupPhone] = useState('');
  const [guestLookupPin, setGuestLookupPin] = useState('');
  const [guestLookupLoading, setGuestLookupLoading] = useState(false);
  const [guestLookupError, setGuestLookupError] = useState<string | null>(null);
  const [cloudOrders, setCloudOrders] = useState<OrderRecord[]>([]);
  const [selectedOrderId, setSelectedOrderId] = useState<string | null>(null);
  const [nowTs, setNowTs] = useState<number>(() => Date.now());
  const [orderSubmitting, setOrderSubmitting] = useState(false);

  const orders = useMemo(() => {
    return user ? cloudOrders : guestOrders;
  }, [user, cloudOrders, guestOrders]);

  const wishlistIds = useMemo(() => {
    return user ? cloudWishlistIds : guestWishlistIds;
  }, [user, cloudWishlistIds, guestWishlistIds]);

  const wishlistProducts = useMemo(() => {
    return wishlistIds
      .map((id) => PRODUCTS.find((p) => p.id === id))
      .filter((p): p is Product => Boolean(p));
  }, [wishlistIds]);

  const wishlistSubtotal = useMemo(
    () => wishlistProducts.reduce((acc, p) => acc + p.price, 0),
    [wishlistProducts]
  );

  useEffect(() => {
    const unsub = onAuthStateChanged(auth, async (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (!nextUser) {
        setUserProfile(null);
        setCloudOrders([]);
        setCloudWishlistIds([]);
        setPointsToUse(0);
        setOnboardingModalOpen(false);
        setOnboardingCelebrationPoints(null);
        return;
      }
      try {
        setCheckoutMode('member');
        const profile = await ensureUserProfile(nextUser);
        setUserProfile(profile);
        setProfileName(profile.displayName);
        setProfilePhone(profile.phone);
        setProfileAddress(profile.address);
        setCustomerName((prev) => prev || profile.displayName);
        setCustomerPhone((prev) => prev || profile.phone);
        setCustomerAddress((prev) => prev || profile.address);
        setPaymentMethod(profile.defaultPaymentMethod);
        setOnboardingName(profile.displayName);
        setOnboardingPhone(profile.phone);
        setOnboardingAddress(profile.address);
        if (!profile.registrationCompleted) {
          let dismissed = false;
          try {
            dismissed =
              window.localStorage.getItem(`mallang_onboarding_dismissed_v1:${nextUser.uid}`) === '1';
          } catch {
            dismissed = false;
          }
          if (!dismissed) {
            setOnboardingTermsAgreed(false);
            setOnboardingPrivacyAgreed(false);
            setOnboardingMarketingAgreed(false);
            setOnboardingExpandedDoc(null);
            setOnboardingError(null);
            setOnboardingCelebrationPoints(null);
            setOnboardingModalOpen(true);
          }
        }
      } catch (err) {
        console.error('Failed to load user profile:', err);
      }
    });
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeUserOrders(
      user.uid,
      (nextOrders) => {
        setCloudOrders(
          nextOrders.map((o) => ({
            id: o.id,
            orderNo: o.orderNo,
            trackingNo: o.trackingNo,
            createdAt: o.createdAt,
            boostSeconds: o.boostSeconds,
            customerName: o.customerName,
            customerPhone: o.customerPhone,
            customerAddress: o.customerAddress,
            paymentMethod: o.paymentMethod,
            items: o.items,
            subtotal: o.subtotal,
            shippingFee: o.shippingFee,
            total: o.total,
            usedPoints: o.usedPoints,
            earnedPoints: o.earnedPoints,
            deliveryMemo: o.deliveryMemo,
          }))
        );
      },
      (err) => {
        console.error('Order subscription error:', err);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  useEffect(() => {
    if (!authReady || !user) return;
    const unsub = subscribeUserWishlist(
      user.uid,
      (nextIds) => {
        setCloudWishlistIds(nextIds);
      },
      (err) => {
        console.error('Wishlist subscription error:', err);
      }
    );
    return () => unsub();
  }, [authReady, user]);

  useEffect(() => {
    const unsub = subscribePublicReviews(
      (nextReviews) => {
        setDbReviews(
          nextReviews.map((r) => ({
            id: r.id,
            userId: r.userId,
            productId: r.productId,
            author: r.author,
            role: r.role,
            rating: `${r.ratingStars}.0`,
            ratingStars: r.ratingStars,
            product: r.product,
            category: r.category,
            date: formatReviewDate(r.createdAt),
            isUserCreated: true,
            createdAtMs: r.createdAt,
            quote: r.quote,
          }))
        );
      },
      (err) => {
        console.error('Public reviews subscription error:', err);
      }
    );
    return () => unsub();
  }, []);

  useEffect(() => {
    if (!reviewFormOpen || editingReviewId || !user) return;
    setReviewAuthor((prev) => {
      if (prev.trim().length > 0) return prev;
      return (userProfile?.displayName || user.displayName || '').slice(0, 40);
    });
  }, [reviewFormOpen, editingReviewId, user, userProfile]);

  useEffect(() => {
    // Ensure guest cart/wishlist/orders do not persist in localStorage across visits
    try {
      window.localStorage.removeItem(WISHLIST_STORAGE_KEY);
      window.localStorage.removeItem(ORDERS_STORAGE_KEY);
    } catch {
      // Ignore storage errors
    }
  }, []);

  useEffect(() => {
    if (orders.length === 0) return;
    const timer = window.setInterval(() => {
      setNowTs(Date.now());
    }, 1000);
    return () => window.clearInterval(timer);
  }, [orders.length]);

  const activeOrder = useMemo(() => {
    if (orders.length === 0) return null;
    return orders.find((o) => o.id === selectedOrderId) ?? orders[0];
  }, [orders, selectedOrderId]);

  const getOrderDeliveryProgress = useCallback(
    (order: OrderRecord) => {
      const elapsedSec = Math.max(
        0,
        Math.floor((nowTs - order.createdAt) / 1000) + (order.boostSeconds ?? 0)
      );
      let stageIdx = 0;
      for (let i = 0; i < DELIVERY_STAGES.length; i += 1) {
        if (elapsedSec >= DELIVERY_STAGES[i].thresholdSec) {
          stageIdx = i;
        }
      }
      const maxSec = DELIVERY_STAGES[DELIVERY_STAGES.length - 1].thresholdSec;
      const progressPct = Math.min(100, Math.max(10, Math.round((elapsedSec / maxSec) * 100)));
      const nextStage =
        stageIdx < DELIVERY_STAGES.length - 1 ? DELIVERY_STAGES[stageIdx + 1] : null;
      const remainingToNext = nextStage
        ? Math.max(1, nextStage.thresholdSec - elapsedSec)
        : 0;
      return {
        elapsedSec,
        stageIdx,
        currentStage: DELIVERY_STAGES[stageIdx],
        nextStage,
        remainingToNext,
        progressPct,
      };
    },
    [nowTs]
  );

  const latestOrderProgress = useMemo(() => {
    if (orders.length === 0) return null;
    return getOrderDeliveryProgress(orders[0]);
  }, [orders, getOrderDeliveryProgress]);

  const filteredProducts = useMemo(() => {
    if (selectedCategory === 'all') return PRODUCTS;
    return PRODUCTS.filter((item) => item.category === selectedCategory);
  }, [selectedCategory]);

  const slimeProducts = useMemo(
    () => PRODUCTS.filter((item) => item.category === 'slime'),
    []
  );
  const wakppuProducts = useMemo(
    () => PRODUCTS.filter((item) => item.category === 'wakppu'),
    []
  );
  const setProducts = useMemo(
    () => PRODUCTS.filter((item) => item.category === 'set'),
    []
  );

  const allReviews = useMemo(() => [...dbReviews, ...REVIEWS], [dbReviews]);

  const averageRatingText = useMemo(() => {
    if (allReviews.length === 0) return '4.9';
    const totalStars = allReviews.reduce((acc, r) => acc + r.ratingStars, 0);
    return (totalStars / allReviews.length).toFixed(1);
  }, [allReviews]);

  const resolveReviewProduct = useCallback((review: ReviewItem): Product => {
    if (review.productId) {
      const byId = PRODUCTS.find((p) => p.id === review.productId);
      if (byId) return byId;
    }
    const label = review.product.trim();
    const byName = PRODUCTS.find(
      (p) => p.name === label || label.includes(p.name) || p.name.includes(label)
    );
    if (byName) return byName;
    if (label.includes('세트')) {
      return PRODUCTS.find((p) => p.id === 'slime-wakppu-set') ?? PRODUCTS[0];
    }
    if (review.category === 'wakppu') {
      return PRODUCTS.find((p) => p.id === 'wakppu-ball') ?? PRODUCTS[0];
    }
    if (review.category === 'set') {
      return PRODUCTS.find((p) => p.id === 'slime-wakppu-set') ?? PRODUCTS[0];
    }
    return PRODUCTS.find((p) => p.id === 'butter-slime') ?? PRODUCTS[0];
  }, []);

  const getReviewHeadline = useCallback((review: ReviewItem): string => {
    if (review.headline && review.headline.trim().length > 0) {
      return review.headline.trim();
    }
    const firstSentence = review.quote.split(/[.!?\n]/)[0]?.trim() || review.product;
    return firstSentence.length > 22 ? `${firstSentence.slice(0, 22)}...` : firstSentence;
  }, []);

  const marqueeReviews = useMemo(() => {
    const featuredIds = [
      'rev-15',
      'rev-1',
      'rev-3',
      'rev-14',
      'rev-16',
      'rev-4',
      'rev-13',
      'rev-2',
    ];
    const curated = featuredIds
      .map((id) => REVIEWS.find((r) => r.id === id))
      .filter((r): r is ReviewItem => Boolean(r));
    return [...dbReviews.slice(0, 4), ...curated];
  }, [dbReviews]);

  const filteredModalReviews = useMemo(() => {
    if (reviewFilter === 'all') return allReviews;
    return allReviews.filter((r) => r.category === reviewFilter);
  }, [allReviews, reviewFilter]);

  const filteredFaqs = useMemo(() => {
    return FAQ_ITEMS.filter((item) => item.category === faqCategory);
  }, [faqCategory]);

  const activeMood = useMemo(
    () => MOOD_OPTIONS.find((m) => m.id === selectedMoodId) ?? MOOD_OPTIONS[0],
    [selectedMoodId]
  );

  const totalItems = useMemo(
    () => cart.reduce((acc, item) => acc + item.quantity, 0),
    [cart]
  );

  const subtotal = useMemo(
    () => cart.reduce((acc, item) => acc + item.product.price * item.quantity, 0),
    [cart]
  );

  const FREE_SHIPPING_THRESHOLD = 30000;
  const shippingFee = subtotal === 0 || subtotal >= FREE_SHIPPING_THRESHOLD ? 0 : 3000;
  const prePointTotal = subtotal + shippingFee;
  const availableMemberPoints = user
    ? Math.max(0, Math.floor(Number(userProfile?.points) || 0))
    : 0;
  const maxUsablePoints = user ? Math.min(availableMemberPoints, prePointTotal) : 0;
  const appliedPoints = user
    ? Math.min(maxUsablePoints, Math.max(0, Math.floor(pointsToUse)))
    : 0;
  const grandTotal = Math.max(0, prePointTotal - appliedPoints);
  const expectedMemberPoints = Math.floor(Math.max(0, subtotal) / 100);
  const freeShippingRemaining = Math.max(0, FREE_SHIPPING_THRESHOLD - subtotal);
  const freeShippingProgress = Math.min(
    100,
    Math.round((subtotal / FREE_SHIPPING_THRESHOLD) * 100)
  );
  const isFreeShippingUnlocked = subtotal >= FREE_SHIPPING_THRESHOLD;

  useEffect(() => {
    try {
      if (cart.length === 0) {
        window.localStorage.removeItem(CART_STORAGE_KEY);
      } else {
        window.localStorage.setItem(CART_STORAGE_KEY, JSON.stringify(cart));
      }
    } catch {
      // Ignore storage quota or private-mode errors
    }
  }, [cart]);

  useEffect(() => {
    if (pointsToUse > maxUsablePoints) {
      setPointsToUse(maxUsablePoints);
    }
  }, [pointsToUse, maxUsablePoints]);

  const freeShippingUpsellProducts = useMemo(() => {
    if (subtotal === 0 || freeShippingRemaining === 0) return [];
    const inCartIds = new Set(cart.map((item) => item.product.id));
    const singleNotInCart = PRODUCTS.filter(
      (p) => !inCartIds.has(p.id) && p.category !== 'set'
    );
    const pool =
      singleNotInCart.length >= 2
        ? singleNotInCart
        : PRODUCTS.filter((p) => !inCartIds.has(p.id));
    const fallbackPool = pool.length > 0 ? pool : PRODUCTS.filter((p) => p.category !== 'set');

    return [...fallbackPool]
      .sort((a, b) => {
        const aUnlocks = a.price >= freeShippingRemaining ? 0 : 1;
        const bUnlocks = b.price >= freeShippingRemaining ? 0 : 1;
        if (aUnlocks !== bUnlocks) return aUnlocks - bUnlocks;
        return a.price - b.price;
      })
      .slice(0, 3);
  }, [cart, subtotal, freeShippingRemaining]);

  const showToast = useCallback((message: string) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMessage(message);
    toastTimerRef.current = window.setTimeout(() => {
      setToastMessage(null);
      toastTimerRef.current = null;
    }, 2400);
  }, []);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
      }
    };
  }, []);

  const handleCopyText = async (text: string, label: string) => {
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
      } else {
        const textarea = document.createElement('textarea');
        textarea.value = text;
        textarea.setAttribute('readonly', '');
        textarea.style.position = 'fixed';
        textarea.style.opacity = '0';
        document.body.appendChild(textarea);
        textarea.select();
        document.execCommand('copy');
        document.body.removeChild(textarea);
      }
      showToast(`${label}가 복사되었습니다.`);
    } catch {
      showToast(`${label} 복사에 실패했습니다. 직접 선택해 복사해 주세요.`);
    }
  };

  const productDetailReviews = useMemo(() => {
    if (!selectedProduct) return [];
    const exact = allReviews.filter(
      (r) => r.productId === selectedProduct.id || r.product === selectedProduct.name
    );
    if (exact.length > 0) return exact;
    return allReviews.filter((r) => r.category === selectedProduct.category);
  }, [allReviews, selectedProduct]);

  const openReviewComposer = (presetProductId?: string) => {
    setEditingReviewId(null);
    setReviewProductId(presetProductId || PRODUCTS[0].id);
    setReviewRatingStars(5);
    setReviewAuthor((userProfile?.displayName || user?.displayName || '').slice(0, 40));
    setReviewRole('힐링용 구매');
    setReviewQuote('');
    setReviewFormError(null);
    setAuthError(null);
    setConfirmDeleteReviewId(null);
    setReviewFormOpen(true);
  };

  const openReviewEditor = (review: ReviewItem) => {
    const matchedProduct =
      PRODUCTS.find((p) => p.id === review.productId || p.name === review.product) ??
      PRODUCTS[0];
    setEditingReviewId(review.id);
    setReviewProductId(matchedProduct.id);
    setReviewRatingStars(review.ratingStars);
    setReviewAuthor(review.author);
    setReviewRole(review.role);
    setReviewQuote(review.quote);
    setReviewFormError(null);
    setConfirmDeleteReviewId(null);
    setReviewFormOpen(true);
  };

  const handleSubmitReview = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) {
      setReviewFormError('Google 계정으로 로그인한 뒤 후기를 등록할 수 있습니다.');
      return;
    }

    const trimmedAuthor = reviewAuthor.trim();
    const trimmedRole = reviewRole.trim();
    const trimmedQuote = reviewQuote.trim();

    if (trimmedAuthor.length < 1 || trimmedAuthor.length > 40) {
      setReviewFormError('표시할 닉네임을 1~40자 이내로 입력해 주세요.');
      return;
    }
    if (trimmedRole.length < 1 || trimmedRole.length > 40) {
      setReviewFormError('한 줄 소개(구매 목적 등)를 1~40자 이내로 입력해 주세요.');
      return;
    }
    if (trimmedQuote.length < 5 || trimmedQuote.length > 400) {
      setReviewFormError('후기 내용은 최소 5자 이상, 400자 이하로 작성해 주세요.');
      return;
    }

    setReviewFormError(null);
    setReviewSubmitting(true);
    try {
      if (editingReviewId) {
        await updateReviewInFirestore(editingReviewId, {
          author: trimmedAuthor,
          role: trimmedRole,
          ratingStars: reviewRatingStars,
          quote: trimmedQuote,
        });
        setReviewFormOpen(false);
        setEditingReviewId(null);
        showToast('작성하신 후기가 수정되었습니다.');
      } else {
        const targetProduct =
          PRODUCTS.find((p) => p.id === reviewProductId) ?? PRODUCTS[0];
        await createReviewInFirestore(user, {
          author: trimmedAuthor,
          role: trimmedRole,
          productId: targetProduct.id,
          product: targetProduct.name,
          category: targetProduct.category,
          ratingStars: reviewRatingStars,
          quote: trimmedQuote,
        });
        setReviewFormOpen(false);
        showToast('소중한 후기가 등록되었습니다!');
      }
    } catch (err) {
      console.error('Review save failed:', err);
      setReviewFormError('후기 저장 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setReviewSubmitting(false);
    }
  };

  const handleDeleteReview = async (reviewId: string) => {
    if (!user) return;
    setDeletingReviewId(reviewId);
    try {
      await deleteReviewInFirestore(reviewId);
      setConfirmDeleteReviewId(null);
      showToast('후기가 삭제되었습니다.');
    } catch (err) {
      console.error('Review delete failed:', err);
      showToast('후기 삭제 중 오류가 발생했습니다.');
    } finally {
      setDeletingReviewId(null);
    }
  };

  const openProductDetail = (product: Product) => {
    if (product.id === 'custom-diy-set') {
      setCustomSetIds([null, null, null]);
      setActiveCustomSlot(0);
    }
    setSelectedProduct(product);
    setDetailTab('detail');
    setDetailQty(1);
    setDetailImageIdx(0);
    if (detailModalBodyRef.current) {
      try {
        detailModalBodyRef.current.scrollTo({ top: 0, behavior: 'smooth' });
      } catch {
        detailModalBodyRef.current.scrollTop = 0;
      }
    }
  };

  const toggleWishlist = async (product: Product, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const exists = wishlistIds.includes(product.id);
    const nextIds = exists
      ? wishlistIds.filter((id) => id !== product.id)
      : [product.id, ...wishlistIds];

    if (user) {
      const prevIds = cloudWishlistIds;
      setCloudWishlistIds(nextIds);
      showToast(
        exists
          ? `${product.name}을(를) 찜 목록에서 뺐어요.`
          : `${product.name}을(를) 찜 목록에 저장했어요.`
      );
      try {
        await saveUserWishlistInFirestore(user, nextIds);
      } catch (err) {
        console.error('Failed to save wishlist:', err);
        setCloudWishlistIds(prevIds);
        showToast('찜 목록 저장 중 문제가 발생했습니다.');
      }
      return;
    }

    setGuestWishlistIds(nextIds);
    showToast(
      exists
        ? `${product.name}을(를) 찜 목록에서 뺐어요.`
        : `${product.name}을(를) 찜 목록에 저장했어요.`
    );
  };

  const handleAddAllWishlistToCart = () => {
    if (wishlistProducts.length === 0) return;
    const regularProducts = wishlistProducts.filter((p) => p.id !== 'custom-diy-set');
    const customSetWishlisted = wishlistProducts.find((p) => p.id === 'custom-diy-set');

    if (regularProducts.length === 0 && customSetWishlisted) {
      setWishlistOpen(false);
      openProductDetail(customSetWishlisted);
      showToast('내 맘대로 세트는 원하는 3개 구성을 먼저 선택해 주세요.');
      return;
    }

    setCart((prev) => {
      const next = [...prev];
      for (const product of regularProducts) {
        const idx = next.findIndex((item) => item.product.id === product.id);
        if (idx >= 0) {
          next[idx] = { ...next[idx], quantity: Math.min(99, next[idx].quantity + 1) };
        } else {
          next.push({ product, quantity: 1 });
        }
      }
      return next;
    });
    setWishlistOpen(false);
    setDrawerTab('cart');
    setCartOpen(true);
    showToast(
      customSetWishlisted
        ? `상품 ${regularProducts.length}종을 담았어요. 내 맘대로 세트는 구성을 직접 선택해 담아 주세요.`
        : `찜한 상품 ${regularProducts.length}종을 모두 장바구니에 담았습니다.`
    );
  };

  const handleAddToCart = (product: Product, openDrawer = false, qty = 1) => {
    const safeQty = Math.min(99, Math.max(1, qty));
    setCart((prev) => {
      const existing = prev.find((item) => item.product.id === product.id);
      if (existing) {
        return prev.map((item) =>
          item.product.id === product.id
            ? { ...item, quantity: Math.min(99, item.quantity + safeQty) }
            : item
        );
      }
      return [...prev, { product, quantity: safeQty }];
    });
    setConfirmClearCart(false);
    if (openDrawer) {
      setDrawerTab('cart');
      setCartOpen(true);
    } else {
      showToast(
        safeQty > 1
          ? `${product.name} ${safeQty}개가 장바구니에 담겼습니다.`
          : `${product.name}이(가) 장바구니에 담겼습니다.`
      );
    }
  };

  const customSelectableProducts = useMemo(
    () => PRODUCTS.filter((p) => p.category !== 'set'),
    []
  );
  const customSlimeOptions = useMemo(
    () => PRODUCTS.filter((p) => p.category === 'slime'),
    []
  );
  const customWakppuOptions = useMemo(
    () => PRODUCTS.filter((p) => p.category === 'wakppu'),
    []
  );

  const selectedCustomItems = useMemo(
    () =>
      customSetIds.map((id) =>
        id ? (customSelectableProducts.find((p) => p.id === id) ?? null) : null
      ) as [Product | null, Product | null, Product | null],
    [customSetIds, customSelectableProducts]
  );

  const pickedCustomItems = useMemo(
    () => selectedCustomItems.filter((item): item is Product => Boolean(item)),
    [selectedCustomItems]
  );
  const pickedCustomCount = pickedCustomItems.length;
  const isCustomSetComplete = pickedCustomCount === 3;

  const customSetSelectedSum = pickedCustomItems.reduce(
    (acc, item) => acc + item.price,
    0
  );
  const customSetOriginalPrice = isCustomSetComplete ? customSetSelectedSum : 19500;
  const customSetFinalPrice = isCustomSetComplete
    ? Math.floor((customSetOriginalPrice * 0.95) / 100) * 100
    : 18500;
  const customSetDiscountAmount = customSetOriginalPrice - customSetFinalPrice;

  const getShortProductLabel = (product: Product) => {
    const shortMap: Record<string, string> = {
      'butter-slime': '버터',
      'clear-slime': '클리어',
      'cloud-milk-slime': '밀크클라우드',
      'peach-crunch-slime': '피치크런치',
      'wakppu-ball': '파스텔',
      'wakppu-strawberry': '베리요거트',
      'wakppu-mint': '민트버터',
    };
    return shortMap[product.id] ?? product.name;
  };

  const formatCustomSelectionSummary = (items: Product[], useShort = false) => {
    const counts = new Map<string, { product: Product; count: number }>();
    for (const item of items) {
      const prev = counts.get(item.id);
      if (prev) {
        prev.count += 1;
      } else {
        counts.set(item.id, { product: item, count: 1 });
      }
    }
    return Array.from(counts.values())
      .map(({ product, count }) => {
        const label = useShort ? getShortProductLabel(product) : product.name;
        return count > 1 ? `${label}×${count}` : label;
      })
      .join(useShort ? '·' : ' + ');
  };

  const buildCustomSetProduct = (): Product => {
    const fallbackProduct =
      customSelectableProducts.find((p) => p.id === 'wakppu-ball') ??
      customSelectableProducts[0];
    const resolvedItems: [Product, Product, Product] = [
      selectedCustomItems[0] ?? fallbackProduct,
      selectedCustomItems[1] ?? fallbackProduct,
      selectedCustomItems[2] ?? fallbackProduct,
    ];
    const resolvedOriginal =
      resolvedItems[0].price + resolvedItems[1].price + resolvedItems[2].price;
    const resolvedFinal = Math.floor((resolvedOriginal * 0.95) / 100) * 100;
    const resolvedDiscount = resolvedOriginal - resolvedFinal;

    const sortedIndices = resolvedItems
      .map((item) =>
        Math.max(
          0,
          customSelectableProducts.findIndex((p) => p.id === item.id)
        )
      )
      .sort((a, b) => a - b);
    const sortedProducts = sortedIndices.map((idx) => customSelectableProducts[idx]);

    const shortSummary = formatCustomSelectionSummary(sortedProducts, true);
    const fullSummary = formatCustomSelectionSummary(sortedProducts, false);

    return {
      id: `custom-set-${sortedIndices[0]}-${sortedIndices[1]}-${sortedIndices[2]}`,
      category: 'set',
      categoryLabel: '자유 선택 세트',
      name: `내 맘대로 세트 (${shortSummary})`,
      spec: fullSummary,
      scent: '선택한 3개 제품 조합별 상이',
      textureLevel: `${formatKRW(resolvedDiscount)} 할인 · 5% 골라 담기`,
      description: `${fullSummary} 조합으로 직접 구성한 커스텀 세트입니다. 단품 합계 대비 5% 할인이 적용되었습니다.`,
      volume: '전체 7종 중 자유 선택 3개',
      baseType: '내 맘대로 골라 담기 커스텀 세트',
      stickiness: '취향 맞춤 3개 조합 · 5% 할인',
      soundProfile: '내가 고른 3가지 촉감 조합',
      detailHeadline: '전체 7종 중 자유롭게 3개 고른 커스텀 세트 (5% 할인)',
      detailStory: `${fullSummary} 구성의 커스텀 세트입니다.`,
      detailPoints: [
        `단품 합계(${formatKRW(resolvedOriginal)}) 대비 5% 즉시 할인 (${formatKRW(resolvedDiscount)} 절약)`,
        `선택 구성: ${fullSummary}`,
      ],
      careNotes: [
        '선택하신 3개 제품이 파손·누수 없도록 개별 완충 포장되어 출고됩니다.',
      ],
      gallery: sortedProducts.map((item) => ({
        src: item.image,
        caption: item.name,
      })),
      originalPrice: resolvedOriginal,
      price: resolvedFinal,
      discountRate: '5% 할인',
      shopTitle: `내 맘대로 세트 (${shortSummary})`,
      circleImageClass: 'object-[50%_54%] scale-[1.06] group-hover:scale-[1.12]',
      image: PRODUCT_IMAGES.setCustomDiy,
      fallbackGradient: 'from-[#F3D1DC] via-[#FFF9EB] to-[#D8EFE5]',
    };
  };

  const handleUpdateQty = (productId: string, delta: number) => {
    setCart((prev) =>
      prev
        .map((item) =>
          item.product.id === productId
            ? { ...item, quantity: Math.min(99, item.quantity + delta) }
            : item
        )
        .filter((item) => item.quantity > 0)
    );
  };

  const handleRemoveFromCart = (productId: string) => {
    setCart((prev) => prev.filter((item) => item.product.id !== productId));
  };

  const handleClearCart = () => {
    setCart([]);
    setPointsToUse(0);
    setConfirmClearCart(false);
    showToast('장바구니를 비웠습니다.');
  };

  const handleReorderItems = (order: OrderRecord) => {
    if (!order.items || order.items.length === 0) return;
    const catalogMap = new Map<string, Product>(
      [...PRODUCTS, ...CARE_ADDON_PRODUCTS].map((p) => [p.id, p])
    );
    const customTemplate = PRODUCTS.find((p) => p.id === 'custom-diy-set') ?? PRODUCTS[0];

    setCart((prev) => {
      const next = [...prev];
      for (const snap of order.items) {
        const qty = Math.min(99, Math.max(1, Math.round(snap.quantity || 1)));
        const known = catalogMap.get(snap.productId);
        const resolvedProduct: Product = known ?? {
          ...customTemplate,
          id: snap.productId,
          name: snap.name,
          shopTitle: snap.name,
          price: snap.unitPrice,
          originalPrice: snap.originalUnitPrice,
          discountRate: snap.discountRate,
          image:
            snap.productId.startsWith('custom-set-') || snap.productId.startsWith('custom-diy-')
              ? PRODUCT_IMAGES.setCustomDiy
              : snap.image || PRODUCT_IMAGES.slimeClear,
        };
        const idx = next.findIndex((item) => item.product.id === resolvedProduct.id);
        if (idx >= 0) {
          next[idx] = {
            ...next[idx],
            quantity: Math.min(99, next[idx].quantity + qty),
          };
        } else {
          next.push({ product: resolvedProduct, quantity: qty });
        }
      }
      return next;
    });
    setConfirmClearCart(false);
    setDrawerTab('cart');
    showToast('주문했던 상품을 장바구니에 다시 담았습니다.');
  };

  const handleGoogleSignIn = async () => {
    setAuthError(null);
    if (isEmbeddedInAppBrowser()) {
      setAuthError(
        '카카오톡·인스타그램·네이버 등 앱 내 브라우저에서는 Google 로그인이 제한될 수 있어요. 오른쪽 상단 메뉴에서 Safari, Chrome 또는 삼성 인터넷으로 열어 로그인하거나 비회원 구매를 이용해 주세요.'
      );
      return;
    }
    setAuthLoading(true);
    try {
      const cred = await signInWithGoogle();
      const displayName = cred.user.displayName || '회원';
      setAuthModalOpen(false);
      showToast(`${displayName}님, 반갑습니다!`);
    } catch (err) {
      console.error('Sign in failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/popup-blocked') {
        setAuthError(
          '브라우저에서 로그인 팝업이 차단되었습니다. Safari·삼성 인터넷 설정에서 팝업 차단을 해제한 뒤 다시 시도해 주세요.'
        );
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        setAuthError(
          '현재 브라우저 환경(시크릿 모드 또는 앱 내 브라우저)에서는 로그인이 제한됩니다. Safari·Chrome·삼성 인터넷 기본 창에서 열어 주세요.'
        );
      } else {
        setAuthError('로그인 창이 닫혔거나 잠시 연결이 원활하지 않습니다. 다시 시도해 주세요.');
      }
    } finally {
      setAuthLoading(false);
    }
  };

  useEffect(() => {
    if (!authModalOpen || !user) {
      setPersonalInfoUnlocked(false);
      setReauthError(null);
    }
  }, [authModalOpen, user]);

  const handleReauthForPersonalInfo = async () => {
    if (!user) return;
    setReauthError(null);
    setAuthError(null);
    if (isEmbeddedInAppBrowser()) {
      setReauthError(
        '앱 내 브라우저에서는 Google 본인 확인 팝업이 제한될 수 있어요. Safari·Chrome·삼성 인터넷 기본 창에서 다시 시도해 주세요.'
      );
      return;
    }
    setReauthLoading(true);
    try {
      const cred = await reauthenticateWithGoogle(user);
      if (cred.user.uid !== user.uid) {
        setReauthError(
          `현재 로그인된 계정(${user.email || '본인 계정'})과 다른 계정이 선택되었습니다. 본인 계정으로 다시 인증해 주세요.`
        );
        return;
      }
      setProfileName(userProfile?.displayName || user.displayName || '');
      setProfilePhone(userProfile?.phone || '');
      setProfileAddress(userProfile?.address || '');
      setPersonalInfoUnlocked(true);
      showToast('본인 확인이 완료되었습니다.');
    } catch (err) {
      console.error('Re-authentication failed:', err);
      const code =
        typeof err === 'object' && err !== null && 'code' in err
          ? String((err as { code?: unknown }).code || '')
          : '';
      if (code === 'auth/user-mismatch') {
        setReauthError(
          `현재 로그인된 계정(${user.email || '본인 계정'})으로 다시 인증해 주세요.`
        );
      } else if (code === 'auth/popup-blocked') {
        setReauthError(
          '브라우저에서 인증 팝업이 차단되었습니다. 팝업 차단을 해제한 뒤 다시 시도해 주세요.'
        );
      } else if (code === 'auth/operation-not-supported-in-this-environment') {
        setReauthError(
          '현재 브라우저 환경에서는 팝업 인증이 제한됩니다. Safari·Chrome·삼성 인터넷 기본 창에서 열어 주세요.'
        );
      } else {
        setReauthError('본인 확인 창이 닫혔거나 인증이 취소되었습니다. 다시 시도해 주세요.');
      }
    } finally {
      setReauthLoading(false);
    }
  };

  const handleSignOut = async () => {
    setAuthLoading(true);
    try {
      await signOutShopper();
      setPersonalInfoUnlocked(false);
      setAuthModalOpen(false);
      showToast('로그아웃되었습니다.');
    } catch (err) {
      console.error('Sign out failed:', err);
    } finally {
      setAuthLoading(false);
    }
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user || !personalInfoUnlocked) return;
    setProfileSaving(true);
    try {
      const updated = await updateUserProfileDetails(user, {
        displayName: profileName,
        phone: profilePhone,
        address: profileAddress,
        defaultPaymentMethod: userProfile?.defaultPaymentMethod || paymentMethod,
        existingProfile: userProfile,
      });
      setUserProfile(updated);
      setCustomerName(updated.displayName);
      setCustomerPhone(updated.phone);
      setCustomerAddress(updated.address);
      showToast('개인정보 및 기본 배송지가 저장되었습니다.');
    } catch (err) {
      console.error('Failed to save profile:', err);
      setAuthError('정보 저장 중 오류가 발생했습니다.');
    } finally {
      setProfileSaving(false);
    }
  };

  const openOnboardingModal = () => {
    setOnboardingName(userProfile?.displayName || user?.displayName || '');
    setOnboardingPhone(userProfile?.phone || '');
    setOnboardingAddress(userProfile?.address || '');
    setOnboardingTermsAgreed(false);
    setOnboardingPrivacyAgreed(false);
    setOnboardingMarketingAgreed(false);
    setOnboardingExpandedDoc(null);
    setOnboardingError(null);
    setOnboardingCelebrationPoints(null);
    setAuthModalOpen(false);
    setOnboardingModalOpen(true);
  };

  const handleCompleteOnboarding = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!user) return;
    const cleanName = onboardingName.trim();
    if (!cleanName) {
      setOnboardingError('이름 또는 닉네임을 입력해 주세요.');
      return;
    }
    if (!onboardingTermsAgreed || !onboardingPrivacyAgreed) {
      setOnboardingError('필수 약관(이용약관 및 개인정보 수집·이용)에 모두 동의해 주세요.');
      return;
    }

    setOnboardingError(null);
    setOnboardingSaving(true);
    try {
      const result = await completeMemberRegistrationInFirestore(user, {
        displayName: cleanName,
        phone: onboardingPhone,
        address: onboardingAddress,
        defaultPaymentMethod: userProfile?.defaultPaymentMethod || paymentMethod,
        marketingAgreed: onboardingMarketingAgreed,
      });
      setUserProfile(result.profile);
      setProfileName(result.profile.displayName);
      setProfilePhone(result.profile.phone);
      setProfileAddress(result.profile.address);
      setCustomerName(result.profile.displayName);
      if (result.profile.phone) setCustomerPhone(result.profile.phone);
      if (result.profile.address) setCustomerAddress(result.profile.address);
      setOnboardingCelebrationPoints(result.awardedPoints);
      showToast(
        result.awardedPoints > 0
          ? `회원가입 완료! 환영 포인트 +${result.awardedPoints.toLocaleString('ko-KR')}P가 지급되었어요.`
          : '회원가입이 완료되었습니다!'
      );
    } catch (err) {
      console.error('Failed to complete member registration:', err);
      setOnboardingError('회원가입 처리 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setOnboardingSaving(false);
    }
  };

  const handlePlaceOrder = async (e: React.FormEvent) => {
    e.preventDefault();
    if (cart.length === 0) {
      setOrderError('장바구니에 담긴 상품이 없습니다.');
      return;
    }
    const trimmedName = customerName.trim();
    const trimmedPhone = customerPhone.trim();
    const trimmedAddress = customerAddress.trim();
    const trimmedMemo = deliveryMemo.trim().slice(0, 120);

    if (!trimmedName || !trimmedPhone || !trimmedAddress) {
      setOrderError('받으시는 분 성함, 연락처, 배송 주소를 모두 입력해 주세요.');
      return;
    }
    if (trimmedPhone.length < 4 || trimmedAddress.length < 3) {
      setOrderError('연락처와 배송 주소를 정확히 입력해 주세요.');
      return;
    }

    const cleanGuestPin = guestOrderPin.replace(/\D/g, '').slice(0, 4);
    if (!user && cleanGuestPin.length !== 4) {
      setOrderError('비회원 주문 조회용 숫자 4자리를 정확히 입력해 주세요.');
      return;
    }

    setOrderError(null);
    const now = Date.now();
    const randomCode = Math.floor(1000 + Math.random() * 9000);
    const trackMid = Math.floor(1000 + Math.random() * 9000);
    const trackEnd = Math.floor(1000 + Math.random() * 9000);
    const orderId = `ord-${now}-${randomCode}`;
    const orderNo = `MP-2026-${randomCode}`;
    const trackingNo = `6842-${trackMid}-${trackEnd}`;
    const orderItems = cart.map(({ product, quantity }) => ({
      productId: product.id,
      name: product.name,
      image: product.image,
      unitPrice: product.price,
      originalUnitPrice: product.originalPrice,
      discountRate: product.discountRate,
      quantity,
    }));

    if (user) {
      setOrderSubmitting(true);
      const redeemedPoints = appliedPoints;
      try {
        const earnedPoints = await createOrderInFirestore(user, {
          id: orderId,
          orderNo,
          trackingNo,
          boostSeconds: 0,
          deliveryStatus: 'paid',
          customerName: trimmedName,
          customerPhone: trimmedPhone,
          customerAddress: trimmedAddress,
          paymentMethod,
          items: orderItems,
          subtotal,
          shippingFee,
          total: grandTotal,
          usedPoints: redeemedPoints,
          deliveryMemo: trimmedMemo || undefined,
        });
        const savedProfile = await completeMemberCheckoutProfileUpdate(user, {
          displayName: trimmedName,
          phone: trimmedPhone,
          address: trimmedAddress,
          defaultPaymentMethod: paymentMethod,
          usedPoints: redeemedPoints,
          earnedPoints,
        });
        setUserProfile(savedProfile);
        setProfileName(savedProfile.displayName);
        setProfilePhone(savedProfile.phone);
        setProfileAddress(savedProfile.address);
        setNowTs(now);
        setSelectedOrderId(orderId);
        setDrawerTab('orders');
        setCart([]);
        setPointsToUse(0);
        setDeliveryMemo('');
        showToast(
          redeemedPoints > 0 && earnedPoints > 0
            ? `주문이 완료되었습니다! ${redeemedPoints.toLocaleString('ko-KR')}P 사용 · +${earnedPoints.toLocaleString('ko-KR')}P 적립`
            : earnedPoints > 0
              ? `주문이 완료되었습니다! +${earnedPoints.toLocaleString('ko-KR')}P가 적립되었어요.`
              : '주문이 완료되었습니다!'
        );
      } catch (err) {
        console.error('Order creation failed:', err);
        setOrderError('주문 저장 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.');
      } finally {
        setOrderSubmitting(false);
      }
      return;
    }

    setOrderSubmitting(true);
    try {
      const result = await createGuestOrderInFirestore(trimmedPhone, cleanGuestPin, {
        id: orderId,
        orderNo,
        trackingNo,
        createdAt: now,
        boostSeconds: 0,
        deliveryStatus: 'paid',
        customerName: trimmedName,
        customerPhone: trimmedPhone,
        customerAddress: trimmedAddress,
        paymentMethod,
        items: orderItems,
        subtotal,
        shippingFee,
        total: grandTotal,
        deliveryMemo: trimmedMemo || undefined,
      });
      setNowTs(now);
      setActiveGuestLookupKey(result.lookupKey);
      setActiveGuestPhoneLabel(trimmedPhone);
      setGuestOrders(result.orders);
      setSelectedOrderId(orderId);
      setGuestLookupPhone(trimmedPhone);
      setGuestLookupPin('');
      setGuestLookupError(null);
      setDrawerTab('orders');
      setCart([]);
      setCustomerName('');
      setCustomerPhone('');
      setCustomerAddress('');
      setDeliveryMemo('');
      setGuestOrderPin('');
      showToast('비회원 주문이 완료되었습니다! 연락처와 숫자 4자리로 언제든 조회할 수 있어요.');
    } catch (err) {
      console.error('Guest order creation failed:', err);
      setOrderError('비회원 주문 저장 중 문제가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setOrderSubmitting(false);
    }
  };

  const handleGuestOrderLookup = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmedPhone = guestLookupPhone.trim();
    const digitsPhone = trimmedPhone.replace(/\D/g, '');
    const cleanPin = guestLookupPin.replace(/\D/g, '').slice(0, 4);

    if (digitsPhone.length < 4) {
      setGuestLookupError('주문 시 입력한 연락처를 정확히 입력해 주세요.');
      return;
    }
    if (cleanPin.length !== 4) {
      setGuestLookupError('주문 시 설정한 숫자 4자리를 정확히 입력해 주세요.');
      return;
    }

    setGuestLookupError(null);
    setGuestLookupLoading(true);
    try {
      const result = await fetchGuestOrdersByLookup(trimmedPhone, cleanPin);
      if (result.orders.length === 0) {
        setGuestLookupError(
          '일치하는 비회원 주문 내역이 없습니다. 연락처와 숫자 4자리를 다시 확인해 주세요.'
        );
        return;
      }
      setNowTs(Date.now());
      setActiveGuestLookupKey(result.lookupKey);
      setActiveGuestPhoneLabel(trimmedPhone);
      setGuestOrders(result.orders);
      setSelectedOrderId(result.orders[0].id);
      setGuestLookupPin('');
      showToast(`비회원 주문 ${result.orders.length}건을 불러왔습니다.`);
    } catch (err) {
      console.error('Guest order lookup failed:', err);
      setGuestLookupError('주문 조회 중 오류가 발생했습니다. 잠시 후 다시 시도해 주세요.');
    } finally {
      setGuestLookupLoading(false);
    }
  };

  const handleResetGuestLookup = () => {
    setActiveGuestLookupKey(null);
    setActiveGuestPhoneLabel('');
    setGuestOrders([]);
    setSelectedOrderId(null);
    setGuestLookupPin('');
    setGuestLookupError(null);
  };

  const handleAdvanceOrderStep = async (orderId: string) => {
    const targetOrder = orders.find((o) => o.id === orderId);
    if (!targetOrder) return;
    const { stageIdx, elapsedSec } = getOrderDeliveryProgress(targetOrder);
    if (stageIdx >= DELIVERY_STAGES.length - 1) return;
    const nextIdx = stageIdx + 1;
    const targetSec = DELIVERY_STAGES[nextIdx].thresholdSec;
    const neededBoost = Math.max(0, targetSec - elapsedSec);
    const nextBoost = Math.min(120, (targetOrder.boostSeconds ?? 0) + neededBoost);
    const nextStatus = DELIVERY_STAGES[nextIdx].id as DeliveryStatusType;

    if (user) {
      try {
        await advanceOrderDeliveryInFirestore(orderId, nextBoost, nextStatus);
      } catch (err) {
        console.error('Failed to advance delivery step:', err);
      }
      return;
    }

    if (activeGuestLookupKey) {
      try {
        const updatedOrders = await advanceGuestOrderDeliveryInFirestore(
          activeGuestLookupKey,
          orderId,
          nextBoost,
          nextStatus
        );
        if (updatedOrders.length > 0) {
          setGuestOrders(updatedOrders);
          return;
        }
      } catch (err) {
        console.error('Failed to advance guest delivery step:', err);
      }
    }

    setGuestOrders((prev) =>
      prev.map((order) =>
        order.id === orderId ? { ...order, boostSeconds: nextBoost } : order
      )
    );
  };

  const hasAnyModalOpen =
    mobileMenuOpen ||
    reviewsModalOpen ||
    Boolean(selectedProduct) ||
    reviewFormOpen ||
    categoryModalOpen ||
    wishlistOpen ||
    cartOpen ||
    authModalOpen ||
    onboardingModalOpen;

  useEffect(() => {
    if (!hasAnyModalOpen) return;
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prevOverflow;
    };
  }, [hasAnyModalOpen]);

  useEffect(() => {
    if (!hasAnyModalOpen) return;
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (onboardingModalOpen) {
        if (onboardingSaving) return;
        if (user && onboardingCelebrationPoints === null) {
          try {
            window.localStorage.setItem(`mallang_onboarding_dismissed_v1:${user.uid}`, '1');
          } catch {
            // Ignore storage errors
          }
        }
        setOnboardingModalOpen(false);
        setOnboardingCelebrationPoints(null);
        return;
      }
      if (reviewFormOpen) {
        if (!reviewSubmitting) setReviewFormOpen(false);
        return;
      }
      if (authModalOpen) {
        setAuthModalOpen(false);
        return;
      }
      if (selectedProduct) {
        setSelectedProduct(null);
        return;
      }
      if (cartOpen) {
        setCartOpen(false);
        return;
      }
      if (wishlistOpen) {
        setWishlistOpen(false);
        return;
      }
      if (reviewsModalOpen) {
        setReviewsModalOpen(false);
        return;
      }
      if (categoryModalOpen) {
        setCategoryModalOpen(false);
        return;
      }
      if (mobileMenuOpen) {
        setMobileMenuOpen(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [
    hasAnyModalOpen,
    onboardingModalOpen,
    onboardingSaving,
    onboardingCelebrationPoints,
    user,
    reviewFormOpen,
    reviewSubmitting,
    authModalOpen,
    selectedProduct,
    cartOpen,
    wishlistOpen,
    reviewsModalOpen,
    categoryModalOpen,
    mobileMenuOpen,
  ]);

  const scrollToSection = (id: string) => {
    setMobileMenuOpen(false);
    const el = document.getElementById(id);
    if (el) {
      try {
        el.scrollIntoView({ behavior: 'smooth' });
      } catch {
        el.scrollIntoView();
      }
    }
  };

  const handleSelectCategoryFromMenu = (category: ProductCategory) => {
    setSelectedCategory(category);
    setMobileMenuOpen(false);
    setCategoryModalOpen(true);
  };

  const jumpToCollectionCategory = (category: ProductCategory) => {
    setCollectionAnchor(category);
    const targetId =
      category === 'all' ? 'collection' : `collection-${category}`;
    const el = document.getElementById(targetId);
    if (el) {
      try {
        el.scrollIntoView({ behavior: 'smooth', block: 'start' });
      } catch {
        el.scrollIntoView();
      }
    }
  };


  return (
    <div className="min-h-dvh w-full max-w-full overflow-x-clip bg-[#FFF9EB] text-[#765B48] selection:bg-[#F3D1DC] selection:text-[#553F30]">
      {/* Top Bar: Clean Minimal Header */}
      <header className="sticky top-0 z-40 h-16 w-full max-w-full border-b border-[#765B48]/12 bg-[#FFF9EB]/95 backdrop-blur-sm">
        <div className="relative flex h-full w-full max-w-full items-center justify-between gap-2 sm:gap-6 pl-2 pr-2 sm:pl-3 sm:pr-6 lg:pl-4 lg:pr-8">
          <div className="flex items-center gap-1.5 sm:gap-3 min-w-0 shrink">
            <button
              type="button"
              aria-label={mobileMenuOpen ? '전체 메뉴 닫기' : '전체 메뉴 열기'}
              aria-expanded={mobileMenuOpen}
              aria-controls="mobile-slide-menu"
              onClick={() => setMobileMenuOpen((prev) => !prev)}
              className="relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center bg-transparent text-[#553F30] hover:text-[#765B48] transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48] rounded-full"
            >
              <span className="sr-only">{mobileMenuOpen ? '전체 메뉴 닫기' : '전체 메뉴 열기'}</span>
              <span className="relative flex h-4 w-5 flex-col items-center justify-center">
                <span
                  className={`absolute h-[2.2px] w-5 rounded-full bg-current transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    mobileMenuOpen ? 'translate-y-0 rotate-45' : '-translate-y-[5.5px] rotate-0'
                  }`}
                />
                <span
                  className={`absolute h-[2.2px] rounded-full bg-current transition-all duration-200 ease-out ${
                    mobileMenuOpen ? 'w-0 opacity-0 scale-x-0' : 'w-4 self-start opacity-100 scale-x-100'
                  }`}
                />
                <span
                  className={`absolute h-[2.2px] w-5 rounded-full bg-current transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                    mobileMenuOpen ? 'translate-y-0 -rotate-45' : 'translate-y-[5.5px] rotate-0'
                  }`}
                />
              </span>
            </button>

            <a
              href="#hero"
              className="font-display text-xl sm:text-2xl text-[#765B48] whitespace-nowrap truncate focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#765B48] rounded-md"
            >
              말랑상점
            </a>
          </div>

          <div className="flex items-center gap-1 sm:gap-1.5 shrink-0">
            <button
              type="button"
              aria-label={`찜한 상품 모아보기 (${wishlistProducts.length})`}
              title={`찜한 상품 (${wishlistProducts.length})`}
              onClick={() => setWishlistOpen(true)}
              className={`group relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent transition-colors duration-200 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48] ${
                wishlistOpen || wishlistProducts.length > 0
                  ? 'text-[#B4536F]'
                  : 'text-[#765B48] hover:text-[#B4536F]'
              }`}
            >
              <Heart
                className="h-[20px] w-[20px] shrink-0 transition-transform duration-200 group-hover:scale-110"
                fill={wishlistOpen || wishlistProducts.length > 0 ? 'currentColor' : 'none'}
              />
              {wishlistProducts.length > 0 && (
                <span className="absolute top-1 right-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#B4536F] px-1 text-[10px] font-bold leading-none text-[#FFF9EB] tabular-nums ring-2 ring-[#FFF9EB]">
                  {wishlistProducts.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label={`장바구니 (${totalItems})`}
              title={`장바구니 (${totalItems})`}
              onClick={() => {
                setDrawerTab('cart');
                setCartOpen(true);
              }}
              className={`group relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent transition-colors duration-200 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48] ${
                cartOpen && drawerTab === 'cart'
                  ? 'text-[#553F30]'
                  : 'text-[#765B48] hover:text-[#553F30]'
              }`}
            >
              <ShoppingBag className="h-[20px] w-[20px] shrink-0 transition-transform duration-200 group-hover:scale-110" />
              {totalItems > 0 && (
                <span className="absolute top-1 right-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#765B48] px-1 text-[10px] font-bold leading-none text-[#FFF9EB] tabular-nums ring-2 ring-[#FFF9EB]">
                  {totalItems}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label={
                (user || activeGuestLookupKey) && orders.length > 0
                  ? `결제 내역 · 배송 조회 (${orders.length})`
                  : '결제 내역 · 배송 조회'
              }
              title={
                (user || activeGuestLookupKey) && orders.length > 0
                  ? `결제 내역 · 배송 조회 (${orders.length})`
                  : '결제 내역 · 배송 조회'
              }
              onClick={() => {
                setDrawerTab('orders');
                setCartOpen(true);
              }}
              className={`group relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent transition-colors duration-200 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48] ${
                cartOpen && drawerTab === 'orders'
                  ? 'text-[#553F30]'
                  : 'text-[#765B48] hover:text-[#553F30]'
              }`}
            >
              <Truck className="h-[20px] w-[20px] shrink-0 transition-transform duration-200 group-hover:scale-110" />
              {(user || activeGuestLookupKey) && orders.length > 0 && (
                <span
                  className={`absolute top-1 right-0.5 inline-flex h-[17px] min-w-[17px] items-center justify-center rounded-full bg-[#D96B43] px-1 text-[10px] font-bold leading-none text-[#FFF9EB] tabular-nums ring-2 ring-[#FFF9EB] ${
                    latestOrderProgress && latestOrderProgress.stageIdx < 4
                      ? 'animate-pulse motion-reduce:animate-none'
                      : ''
                  }`}
                >
                  {orders.length}
                </span>
              )}
            </button>

            <button
              type="button"
              aria-label={user ? `${userProfile?.displayName || user.displayName || '회원'} 계정 관리` : '로그인 / 회원가입'}
              title={user ? `${userProfile?.displayName || user.displayName || '회원'} 계정 관리` : '로그인 / 회원가입'}
              onClick={() => {
                setAuthError(null);
                setAuthModalOpen(true);
              }}
              className="group relative inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent text-[#765B48] hover:text-[#553F30] transition-colors duration-200 shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48]"
            >
              {user ? (
                user.photoURL ? (
                  <SafeImage
                    src={user.photoURL}
                    alt={userProfile?.displayName || user.displayName || '회원 프로필'}
                    variant="avatar"
                    className="h-7 w-7 rounded-full object-cover transition-transform duration-200 group-hover:scale-110"
                  />
                ) : (
                  <UserIcon className="h-[20px] w-[20px] shrink-0 transition-transform duration-200 group-hover:scale-110" />
                )
              ) : (
                <LogIn className="h-[20px] w-[20px] shrink-0 transition-transform duration-200 group-hover:scale-110" />
              )}
            </button>
          </div>
        </div>
      </header>

      {/* Smooth Animated Slide-Over Menu with Blurred Backdrop (Left Side) */}
      <div
        id="mobile-slide-menu"
        role="dialog"
        aria-modal="true"
        aria-label="전체 메뉴"
        aria-hidden={!mobileMenuOpen}
        className={`fixed inset-0 z-50 transition-all duration-300 ${
          mobileMenuOpen ? 'pointer-events-auto visible' : 'pointer-events-none invisible'
        }`}
      >
        {/* Soft Blurred & Translucent Backdrop Overlay */}
        <div
          onClick={() => setMobileMenuOpen(false)}
          aria-hidden="true"
          className={`fixed inset-0 bg-[#553F30]/35 backdrop-blur-md transition-opacity duration-[350ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileMenuOpen ? 'opacity-100' : 'opacity-0'
          }`}
        />

        {/* Rounded Butter Yellow & Cocoa Brown Slide-Over Panel */}
        <aside
          className={`fixed top-0 left-0 bottom-0 flex w-[86vw] max-w-[360px] flex-col rounded-r-[32px] border-r-2 border-[#765B48]/18 bg-[#FFF9EB] text-[#553F30] shadow-2xl transition-transform duration-[350ms] ease-[cubic-bezier(0.22,1,0.36,1)] ${
            mobileMenuOpen ? 'translate-x-0' : '-translate-x-full'
          }`}
        >
          {/* Warm Butter Yellow Header Band */}
          <div className="relative overflow-hidden rounded-tr-[30px] rounded-b-[26px] border-b border-[#765B48]/14 bg-[#F7E6A1] px-5 pt-5 pb-5">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-display text-2xl leading-none text-[#553F30]">
                  말랑상점
                </div>
                <p className="mt-1 text-xs font-medium text-[#765B48]">
                  슬라임 · 왁뿌볼
                </p>
              </div>
              <button
                type="button"
                aria-label="전체 메뉴 닫기"
                onClick={() => setMobileMenuOpen(false)}
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-full bg-transparent text-[#553F30] hover:text-[#765B48] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Member Login / Profile Strip */}
            <div className="mt-4">
              {user ? (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthError(null);
                    setAuthModalOpen(true);
                  }}
                  className="flex w-full min-h-[48px] items-center justify-between gap-3 rounded-[20px] border border-[#765B48]/18 bg-[#FFF9EB]/95 px-4 py-3 text-left shadow-xs hover:bg-white transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-3 min-w-0">
                    {user.photoURL ? (
                      <SafeImage
                        src={user.photoURL}
                        alt={userProfile?.displayName || user.displayName || '회원'}
                        variant="avatar"
                        className="h-9 w-9 shrink-0 rounded-full object-cover border border-[#765B48]/20"
                      />
                    ) : (
                      <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#F6C6AD]/60 text-[#553F30]">
                        <UserIcon className="h-4 w-4" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate text-sm font-semibold text-[#553F30]">
                        {userProfile?.displayName || user.displayName || '말랑상점 회원'}님
                      </div>
                      <div className="text-[11px] text-[#765B48] tabular-nums">
                        보유 포인트 {(userProfile?.points ?? 0).toLocaleString('ko-KR')}P · 계정 관리
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#765B48]" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => {
                    setMobileMenuOpen(false);
                    setAuthError(null);
                    setAuthModalOpen(true);
                  }}
                  className="flex w-full items-center justify-between gap-3 rounded-[20px] bg-[#765B48] px-4 py-3 text-left text-[#FFF9EB] shadow-xs hover:bg-[#553F30] transition-colors cursor-pointer"
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-[12px] bg-[#F7E6A1] text-[#553F30]">
                      <LogIn className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold">로그인 / 회원가입</div>
                      <div className="text-[11px] text-[#F7E6A1]/90">
                        첫 가입 +1,000P 즉시 지급 · 1% 적립
                      </div>
                    </div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#F7E6A1]" />
                </button>
              )}
            </div>
          </div>

          {/* Curated Navigation Links with Staggered Slide-In */}
          <nav
            aria-label="전체 메뉴 이동"
            className="flex-1 overflow-y-auto px-4 py-4 space-y-1.5"
          >
            {[
              { id: 'problem', label: '브랜드 소개', sub: '촉감 찾기 · 말랑상점 이야기' },
              { id: 'features', label: '특징', sub: '촉감 · 색감 · 놀이 포인트' },
              { id: 'collection', label: '제품', sub: '전체 메뉴 · 슬라임 · 왁뿌볼 · 세트' },
              { id: 'wakppu-playground', label: '왁뿌볼 체험', sub: '직접 눌러 보는 왁스 깨기' },
              { id: 'review', label: '후기', sub: '예시 후기 · 고객 후기' },
              { id: 'faq', label: '자주 묻는 질문', sub: '관리법 · 액티베이터 · 교환' },
              { id: 'information', label: '이용 안내', sub: '응급처치 · 배송 · 고객센터' },
            ].map((item, idx) => {
              if (item.id === 'collection') {
                const subCategories: {
                  cat: ProductCategory;
                  label: string;
                  count: number;
                }[] = [
                  { cat: 'all', label: '전체 메뉴', count: PRODUCTS.length },
                  {
                    cat: 'slime',
                    label: '슬라임',
                    count: PRODUCTS.filter((p) => p.category === 'slime').length,
                  },
                  {
                    cat: 'wakppu',
                    label: '왁뿌볼',
                    count: PRODUCTS.filter((p) => p.category === 'wakppu').length,
                  },
                  {
                    cat: 'set',
                    label: '세트',
                    count: PRODUCTS.filter((p) => p.category === 'set').length,
                  },
                ];

                return (
                  <div
                    key={item.id}
                    style={{ transitionDelay: mobileMenuOpen ? `${idx * 40 + 50}ms` : '0ms' }}
                    className={`rounded-[20px] border transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] ${
                      hamburgerProductOpen
                        ? 'border-[#765B48]/15 bg-[#F7E6A1]/22'
                        : 'border-transparent'
                    } ${mobileMenuOpen ? 'translate-x-0 opacity-100' : '-translate-x-5 opacity-0'}`}
                  >
                    <button
                      type="button"
                      aria-expanded={hamburgerProductOpen}
                      onClick={() => setHamburgerProductOpen((prev) => !prev)}
                      className="group flex w-full min-h-[50px] items-center justify-between gap-3 rounded-[20px] px-4 py-2.5 text-left hover:bg-[#F7E6A1]/50 active:scale-[0.98] transition-all cursor-pointer"
                    >
                      <div className="min-w-0">
                        <div className="text-[15px] font-semibold text-[#553F30]">
                          {item.label}
                        </div>
                        <div className="text-[12px] text-[#7E624D] truncate">{item.sub}</div>
                      </div>
                      <ChevronRight
                        className={`h-4 w-4 shrink-0 text-[#7E624D] transition-transform duration-200 group-hover:text-[#553F30] ${
                          hamburgerProductOpen ? 'rotate-90 text-[#553F30]' : 'rotate-0'
                        }`}
                      />
                    </button>

                    {hamburgerProductOpen && (
                      <div className="grid grid-cols-2 gap-2 px-3 pb-3 pt-1">
                        {subCategories.map((sub) => {
                          const active = selectedCategory === sub.cat;
                          return (
                            <button
                              key={sub.cat}
                              type="button"
                              onClick={() => handleSelectCategoryFromMenu(sub.cat)}
                              className={`flex min-h-[44px] items-center justify-between rounded-[14px] border px-3 py-2 text-xs font-semibold transition-all active:scale-[0.97] cursor-pointer ${
                                active
                                  ? 'border-[#765B48] bg-[#765B48] text-[#FFF9EB] shadow-xs'
                                  : 'border-[#765B48]/16 bg-[#FFF9EB] text-[#553F30] hover:bg-[#F7E6A1]'
                              }`}
                            >
                              <span>{sub.label}</span>
                              <span
                                className={`text-[10px] tabular-nums ${
                                  active ? 'text-[#F7E6A1]' : 'text-[#7E624D]'
                                }`}
                              >
                                {sub.count}종
                              </span>
                            </button>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              }

              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => scrollToSection(item.id)}
                  style={{ transitionDelay: mobileMenuOpen ? `${idx * 40 + 50}ms` : '0ms' }}
                  className={`group flex w-full min-h-[50px] items-center justify-between gap-3 rounded-[20px] border border-transparent px-4 py-2.5 text-left transition-all duration-300 ease-[cubic-bezier(0.22,1,0.36,1)] hover:border-[#765B48]/15 hover:bg-[#F7E6A1]/50 active:scale-[0.98] cursor-pointer ${
                    mobileMenuOpen ? 'translate-x-0 opacity-100' : '-translate-x-5 opacity-0'
                  }`}
                >
                  <div className="min-w-0">
                    <div className="text-[15px] font-semibold text-[#553F30]">
                      {item.label}
                    </div>
                    <div className="text-[12px] text-[#7E624D] truncate">{item.sub}</div>
                  </div>
                  <ChevronRight className="h-4 w-4 shrink-0 text-[#7E624D] transition-transform duration-200 group-hover:translate-x-0.5 group-hover:text-[#553F30]" />
                </button>
              );
            })}
          </nav>

          {/* Bottom Rounded Store Actions */}
          <div className="border-t border-[#765B48]/12 bg-[#F7E6A1]/22 px-4 py-4 space-y-2.5 rounded-br-[32px]">
            <button
              type="button"
              onClick={() => {
                setMobileMenuOpen(false);
                setWishlistOpen(true);
              }}
              className="flex min-h-[44px] w-full items-center justify-between rounded-[16px] border border-[#B4536F]/25 bg-[#F3D1DC]/40 px-4 py-2 text-xs font-semibold text-[#553F30] hover:bg-[#F3D1DC]/70 transition-colors cursor-pointer"
            >
              <span className="inline-flex items-center gap-2">
                <Heart
                  className="h-4 w-4 text-[#B4536F]"
                  fill={wishlistProducts.length > 0 ? 'currentColor' : 'none'}
                />
                <span>찜한 상품 모아보기</span>
              </span>
              <span className="font-bold text-[#B4536F] tabular-nums">
                {wishlistProducts.length}개
              </span>
            </button>
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDrawerTab('orders');
                  setCartOpen(true);
                }}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[18px] border border-[#765B48]/22 bg-[#FFF9EB] px-3 py-2 text-xs font-semibold text-[#553F30] hover:bg-[#F7E6A1] transition-colors cursor-pointer"
              >
                <Truck className="h-4 w-4 text-[#765B48]" />
                <span>결제 · 배송</span>
                {(user || activeGuestLookupKey) && orders.length > 0 && (
                  <span className="tabular-nums font-bold text-[#765B48]">
                    ({orders.length})
                  </span>
                )}
              </button>
              <button
                type="button"
                onClick={() => {
                  setMobileMenuOpen(false);
                  setDrawerTab('cart');
                  setCartOpen(true);
                }}
                className="flex min-h-[46px] items-center justify-center gap-1.5 rounded-[18px] bg-[#765B48] px-3 py-2 text-xs font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
              >
                <ShoppingBag className="h-4 w-4" />
                <span>장바구니 ({totalItems})</span>
              </button>
            </div>
            <p className="text-center text-[11px] text-[#7E624D]">
              평일 10:00 ~ 17:00 · 평균 2~3일 배송
            </p>
          </div>
        </aside>
      </div>

      {/* Subtle Toast Notification */}
      {toastMessage && (
        <div
          role="status"
          aria-live="polite"
          className="fixed bottom-5 left-4 right-4 sm:left-auto sm:right-6 z-[90] mx-auto flex max-w-md items-center justify-between gap-3 rounded-[20px] border border-[#765B48]/20 bg-[#765B48] px-4 py-3 text-sm font-medium text-[#FFF9EB] shadow-lg"
        >
          <div className="flex items-center gap-2.5 min-w-0">
            <CheckCircle2 className="h-4 w-4 shrink-0 text-[#F7E6A1]" />
            <span className="break-keep">{toastMessage}</span>
          </div>
          {toastMessage.includes('장바구니') && !toastMessage.includes('비워') && (
            <button
              type="button"
              onClick={() => {
                setDrawerTab('cart');
                setCartOpen(true);
              }}
              className="min-h-[36px] shrink-0 px-2 underline underline-offset-2 text-[#F7E6A1] whitespace-nowrap cursor-pointer"
            >
              장바구니 보기
            </button>
          )}
        </div>
      )}

      <main className="w-full max-w-full overflow-x-hidden">
        {/* SECTION 01: HERO (Butter Yellow #F7E6A1) */}
        <section
          id="hero"
          className="relative w-full max-w-full overflow-x-hidden bg-[#F7E6A1] border-b border-[#765B48]/12"
        >
          <div className="mx-auto w-full max-w-[1200px] px-4 py-10 md:px-6 md:py-16 lg:px-8 lg:py-24">
            <div className="grid grid-cols-1 items-stretch gap-8 md:grid-cols-12 md:gap-8 lg:gap-12">
              <div className="relative z-10 flex min-w-0 flex-col justify-center md:col-span-6">
                <div className="mb-4 md:mb-5 flex flex-wrap items-center gap-2 text-sm font-medium text-[#765B48]">
                  <span>말랑상점</span>
                  <span aria-hidden="true">·</span>
                  <span>수제 슬라임 &amp; 왁뿌볼</span>
                </div>

                <h1 className="font-display text-[clamp(2.25rem,4.4vw,3.75rem)] leading-[1.18] text-[#553F30] [text-wrap:balance]">
                  오늘의 기분을
                  <br />
                  말랑하게!
                </h1>

                <p className="mt-4 md:mt-5 max-w-xl text-base lg:text-lg leading-[1.7] text-[#553F30]/90 break-keep text-pretty">
                  직접 배합해 더 쫀쫀한 클리어·버터 슬라임과 바삭하게 깨지는 왁뿌볼.
                  <br />
                  책상 위에서 가볍게 즐기는 말랑한 취미를 만나 보세요.
                </p>

                <div className="mt-7 md:mt-8 flex flex-wrap items-center gap-4">
                  <button
                    type="button"
                    onClick={() => scrollToSection('collection')}
                    className="inline-flex min-h-[48px] w-full min-[601px]:w-auto items-center justify-center rounded-[22px] bg-[#765B48] px-8 py-3.5 text-base font-semibold text-[#FFF9EB] shadow-sm hover:bg-[#553F30] hover:-translate-y-0.5 transition-all duration-200 whitespace-nowrap shrink-0 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#553F30]"
                  >
                    제품 구경하기
                  </button>
                </div>

                <div className="mt-8 md:mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[#765B48]/15 pt-5 md:pt-6 text-sm text-[#553F30]/85">
                  <span>작업실 직접 제작</span>
                  <span aria-hidden="true">·</span>
                  <span>전용 액티베이터 동봉</span>
                  <span aria-hidden="true">·</span>
                  <span>30,000원 이상 무료 배송</span>
                </div>
              </div>

              <div className="relative min-w-0 md:col-span-6">
                <div className="h-full w-full overflow-hidden rounded-[24px] border-2 border-[#765B48]/18 bg-[#FFF9EB] p-2.5 md:p-3 shadow-sm">
                  <div className="relative h-full min-h-[240px] md:min-h-[320px] lg:min-h-[380px] w-full overflow-hidden rounded-[18px]">
                    <SafeImage
                      src={PRODUCT_IMAGES.heroStudio}
                      alt="버터 옐로와 소프트 피치 슬라임, 왁뿌볼이 담긴 말랑상점 대표 제품 사진"
                      variant="hero"
                      loading="eager"
                      fallbackTitle="말랑상점 슬라임 & 왁뿌볼"
                      fallbackGradient="from-[#F7E6A1] via-[#FFF9EB] to-[#F6C6AD]"
                      className="h-full w-full object-cover"
                    />
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 02: PROBLEM (Cream White #FFF9EB) */}
        <section id="problem" className="w-full max-w-full overflow-x-hidden bg-[#FFF9EB] py-12 md:py-16 lg:py-24">
          <div className="mx-auto w-full max-w-[1200px] px-4 md:px-6 lg:px-8">
            <div className="grid grid-cols-1 items-center gap-8 md:grid-cols-12 md:gap-8 lg:gap-14">
              <div className="min-w-0 md:col-span-5">
                <h2 className="font-display text-[clamp(1.85rem,3vw,2.65rem)] leading-[1.25] text-[#553F30] [text-wrap:balance]">
                  오늘도 똑같은 하루가
                  <br />
                  지루하다면?
                </h2>
                <p className="mt-5 text-[16px] leading-[1.75] text-[#765B48] break-keep text-pretty">
                  하루 종일 키보드와 스마트폰만 만지다 보면 괜히 손이 심심하고 답답할 때가 있잖아요.
                </p>
                <p className="mt-4 text-[16px] leading-[1.75] text-[#765B48] break-keep text-pretty">
                  말랑상점은 책상 위에 두고 잠깐씩 주무르기 좋은 수제 슬라임과 왁뿌볼을 직접 만들고 있어요.
                </p>
              </div>

              <div className="min-w-0 md:col-span-7">
                <div className="w-full max-w-full rounded-[24px] border border-[#765B48]/15 bg-[#F6C6AD]/25 p-5 md:p-6 lg:p-8">
                  <div>
                    <h3 className="font-sans text-[20px] sm:text-[22px] font-bold leading-[1.35] tracking-[-0.02em] text-[#553F30] break-keep">
                      지금 내 기분에 맞는 촉감 찾기
                    </h3>
                  </div>

                  <div className="mt-5 flex flex-wrap gap-2.5" role="tablist" aria-label="상황별 촉감 추천">
                    {MOOD_OPTIONS.map((mood) => {
                      const isActive = mood.id === selectedMoodId;
                      return (
                        <button
                          key={mood.id}
                          type="button"
                          role="tab"
                          aria-selected={isActive}
                          onClick={() => setSelectedMoodId(mood.id)}
                          className={`min-h-[44px] rounded-[16px] px-4 py-2.5 text-sm font-medium text-left transition-colors duration-200 cursor-pointer ${
                            isActive
                              ? 'bg-[#765B48] text-[#FFF9EB]'
                              : 'bg-[#FFF9EB] text-[#765B48] border border-[#765B48]/15 hover:bg-[#F7E6A1]/60'
                          }`}
                        >
                          {mood.label}
                        </button>
                      );
                    })}
                  </div>

                  <div className="mt-6 rounded-[18px] bg-[#FFF9EB] p-5 md:p-6 border border-[#765B48]/12">
                    <h4 className="font-sans text-[17px] sm:text-[18px] font-bold leading-[1.45] tracking-[-0.015em] text-[#553F30] break-keep">
                      {activeMood.headline}
                    </h4>
                    <p className="mt-2.5 whitespace-pre-line text-[16px] leading-[1.7] text-[#765B48] break-keep">
                      {activeMood.detail}
                    </p>
                    <div className="mt-5 flex flex-wrap items-center justify-between gap-4 border-t border-[#765B48]/12 pt-4">
                      <div className="min-w-0">
                        <span className="block text-xs text-[#7E624D]">추천 제품</span>
                        <span className="font-semibold text-[#553F30]">
                          {activeMood.recommendedLabel}
                        </span>
                      </div>
                      <button
                        type="button"
                        onClick={() => jumpToCollectionCategory(activeMood.recommendedCategory)}
                        className="min-h-[44px] rounded-[16px] bg-[#F7E6A1] px-5 py-2.5 text-sm font-semibold text-[#553F30] border border-[#765B48]/20 hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors duration-200 whitespace-nowrap cursor-pointer"
                      >
                        보러 가기
                      </button>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </div>
        </section>

        {/* SECTION 03: FEATURES & COLLECTION */}
        <section
          id="features"
          className="w-full max-w-full overflow-x-hidden border-y border-[#765B48]/10 bg-[#FFF9EB] py-12 md:py-16 lg:py-24"
        >
          <div className="mx-auto w-full max-w-[1200px] px-4 md:px-6 lg:px-8">
            <div className="mx-auto max-w-2xl text-center">
              <h2 className="font-display text-[clamp(1.85rem,3vw,2.6rem)] text-[#553F30] [text-wrap:balance]">
                말랑상점이 신경 쓴 것들
              </h2>
              <p className="mt-3 text-[16px] leading-[1.7] text-[#765B48] break-keep text-pretty">
                손에 덜 묻는 베이스 배합부터 편안한 파스텔 색감까지, 매일 만지기 좋게 만들었어요.
              </p>
            </div>

            {/* 3 Feature Cards Grid with Hover Elevation */}
            <div className="feature-cards-grid mt-12 gap-6 lg:gap-8">
              <article className="group min-w-0 rounded-[24px] border border-[#765B48]/15 bg-[#F7E6A1]/45 p-6 sm:p-7 transition-all duration-200 hover:-translate-y-2 hover:shadow-md">
                <div className="mb-5 flex items-center">
                  <FeatureIllustration type="soft" />
                </div>
                <h3 className="font-display text-2xl text-[#553F30]">말랑말랑한 촉감</h3>
                <p className="mt-3 text-[16px] leading-[1.7] text-[#765B48] break-keep text-pretty">
                  손에 잘 들러붙지 않는 탱글한 클리어부터 폭신한 버터·클라우드까지 취향대로 고를 수 있어요.
                </p>
              </article>

              <article className="group min-w-0 rounded-[24px] border border-[#765B48]/15 bg-[#F6C6AD]/45 p-6 sm:p-7 transition-all duration-200 hover:-translate-y-2 hover:shadow-md">
                <div className="mb-5 flex items-center">
                  <FeatureIllustration type="color" />
                </div>
                <h3 className="font-display text-2xl text-[#553F30]">알록달록한 색감</h3>
                <p className="mt-3 text-[16px] leading-[1.7] text-[#765B48] break-keep text-pretty">
                  눈이 시린 원색 대신 버터 크림과 피치, 파스텔 핑크로 은은하게 조색해 책상 위에 두어도 예뻐요.
                </p>
              </article>

              <article className="group min-w-0 rounded-[24px] border border-[#765B48]/15 bg-[#F3D1DC]/55 p-6 sm:p-7 transition-all duration-200 hover:-translate-y-2 hover:shadow-md">
                <div className="mb-5 flex items-center">
                  <FeatureIllustration type="play" />
                </div>
                <h3 className="font-display text-2xl text-[#553F30]">즐거운 감각 놀이</h3>
                <p className="mt-3 text-[16px] leading-[1.7] text-[#765B48] break-keep text-pretty">
                  슬라임 기포가 톡톡 터지는 소리와 왁뿌볼 껍질이 바삭하게 깨지는 손맛이 심심할 틈을 없애 줘요.
                </p>
              </article>
            </div>

            {/* Integrated Curated Collection Grid */}
            <div id="collection" className="mt-20 pt-4 scroll-mt-24">
              {/* Quick-Jump Category Navigation */}
              <div className="flex justify-center">
                <div
                  className="inline-flex max-w-full flex-wrap items-center justify-center gap-2 rounded-[20px] border border-[#765B48]/15 bg-[#F7E6A1]/40 p-2"
                  role="navigation"
                  aria-label="제품 카테고리 바로가기"
                >
                  {[
                    { key: 'all', label: '전체' },
                    { key: 'slime', label: '슬라임' },
                    { key: 'wakppu', label: '왁뿌볼' },
                    { key: 'set', label: '세트' },
                  ].map((tab) => {
                    const active = collectionAnchor === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() =>
                          jumpToCollectionCategory(tab.key as ProductCategory)
                        }
                        className={`min-h-[44px] rounded-[15px] px-4 sm:px-5 py-2.5 text-sm font-semibold transition-all duration-150 whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#765B48] text-[#FFF9EB] shadow-xs'
                            : 'text-[#765B48] hover:bg-[#FFF9EB]/70 hover:text-[#553F30]'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="mt-12 space-y-14">
                  {/* 01. 슬라임 */}
                  <div
                    id="collection-slime"
                    className="scroll-mt-24 grid grid-cols-2 gap-x-4 gap-y-9 md:gap-x-8 md:gap-y-12 min-[1025px]:grid-cols-4"
                  >
                    {slimeProducts.map((product) => (
                      <div key={product.id} className="relative flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          aria-label={`${product.shopTitle} 상세 페이지로 이동`}
                          className="group flex w-full flex-col items-center text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#765B48] rounded-[24px]"
                        >
                          <ProductImage
                            src={product.image}
                            alt={product.name}
                            fallbackGradient={product.fallbackGradient}
                            title={product.name}
                            aspectClass="aspect-square"
                            imageClass={product.circleImageClass}
                          />

                          <h4 className="mt-4 text-[15px] sm:text-base font-semibold text-[#553F30] group-hover:underline underline-offset-4 decoration-[#765B48]/45 break-keep">
                            {product.shopTitle}
                          </h4>

                          <div className="mt-1 flex items-center justify-center gap-1.5 text-sm tabular-nums">
                            {product.originalPrice && (
                              <span className="text-xs text-[#7E624D] line-through">
                                {formatKRW(product.originalPrice)}
                              </span>
                            )}
                            <span className="font-medium text-[#765B48]">
                              {formatKRW(product.price)}
                            </span>
                          </div>
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* 02. 왁뿌볼 */}
                  <div
                    id="collection-wakppu"
                    className="scroll-mt-24 mx-auto grid max-w-[900px] grid-cols-2 gap-x-4 gap-y-9 min-[601px]:grid-cols-3 md:gap-x-8 md:gap-y-12"
                  >
                    {wakppuProducts.map((product) => (
                      <div key={product.id} className="relative flex flex-col items-center">
                        <button
                          type="button"
                          onClick={() => openProductDetail(product)}
                          aria-label={`${product.shopTitle} 상세 페이지로 이동`}
                          className="group flex w-full flex-col items-center text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#765B48] rounded-[24px]"
                        >
                          <ProductImage
                            src={product.image}
                            alt={product.name}
                            fallbackGradient={product.fallbackGradient}
                            title={product.name}
                            aspectClass="aspect-square"
                            imageClass={product.circleImageClass}
                          />

                          <h4 className="mt-4 text-[15px] sm:text-base font-semibold text-[#553F30] group-hover:underline underline-offset-4 decoration-[#765B48]/45 break-keep">
                            {product.shopTitle}
                          </h4>

                          <div className="mt-1 flex items-center justify-center gap-1.5 text-sm tabular-nums">
                            {product.originalPrice && (
                              <span className="text-xs text-[#7E624D] line-through">
                                {formatKRW(product.originalPrice)}
                              </span>
                            )}
                            <span className="font-medium text-[#765B48]">
                              {formatKRW(product.price)}
                            </span>
                          </div>
                        </button>
                      </div>
                    ))}
                  </div>

                  {/* 03. 세트 할인 (시그니처 세트 + 내 맘대로 세트) */}
                  <div
                    id="collection-set"
                    className="scroll-mt-24 mx-auto grid max-w-[560px] grid-cols-2 gap-x-4 gap-y-9 md:gap-x-12 md:gap-y-12"
                  >
                    {setProducts.map((product) => {
                      const isCustomCard = product.id === 'custom-diy-set';
                      return (
                        <div key={product.id} className="relative flex flex-col items-center">
                          <button
                            type="button"
                            onClick={() => openProductDetail(product)}
                            aria-label={`${product.shopTitle} 상세 페이지로 이동`}
                            className="group flex w-full flex-col items-center text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#765B48] rounded-[24px]"
                          >
                            <ProductImage
                              src={product.image}
                              alt={product.name}
                              fallbackGradient={product.fallbackGradient}
                              title={product.name}
                              aspectClass="aspect-square"
                              imageClass={product.circleImageClass}
                            />

                            <h4 className="mt-4 text-[15px] sm:text-base font-semibold text-[#553F30] group-hover:underline underline-offset-4 decoration-[#765B48]/45 break-keep">
                              {product.shopTitle}
                            </h4>

                            <div className="mt-1 flex flex-wrap items-center justify-center gap-1.5 text-sm tabular-nums">
                              {product.originalPrice && (
                                <span className="text-xs text-[#7E624D] line-through">
                                  {formatKRW(product.originalPrice)}
                                </span>
                              )}
                              <span className="font-semibold text-[#765B48]">
                                {formatKRW(product.price)}
                                {isCustomCard ? '~' : ''}
                              </span>
                              {product.discountRate && (
                                <span className="text-xs font-bold text-[#A14D3A]">
                                  {product.discountRate}
                                </span>
                              )}
                            </div>
                          </button>
                        </div>
                      );
                    })}
                  </div>
                </div>
            </div>

            {/* Interactive Wakppu Ball Pop & Squish Playground */}
            <div id="wakppu-playground">
              <WakppuPopPlayground />
            </div>
          </div>
        </section>


        {/* SECTION 05: REVIEW & TRUST */}
        <section id="review" className="w-full max-w-full overflow-x-hidden bg-[#FFF9EB] py-16 sm:py-24">
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
            <div className="text-center">
              <div className="text-sm font-medium text-[#7E624D]">
                <strong className="font-semibold text-[#553F30]">예시 후기</strong>{' '}
                <span aria-hidden="true">·</span> 평균{' '}
                <strong className="tabular-nums font-semibold text-[#553F30]">
                  {averageRatingText} / 5.0
                </strong>{' '}
                <span aria-hidden="true">·</span> 재구매율{' '}
                <strong className="tabular-nums font-semibold text-[#553F30]">94%</strong>{' '}
                <span className="text-xs text-[#7E624D]">(예시 수치)</span>
              </div>
              <h2 className="mt-1.5 font-display text-[clamp(1.85rem,3vw,2.55rem)] text-[#553F30] [text-wrap:balance]">
                베스트 리뷰 (예시 후기)
              </h2>
              <p className="mt-1.5 text-xs sm:text-sm text-[#7E624D] break-keep">
                아래 기본 노출 후기는 쇼핑몰 구성 안내를 위해 작성된 예시 후기입니다.
              </p>
            </div>
          </div>

          {/* Continuous Right-to-Left Auto-Scrolling Review Marquee */}
          <div className="review-marquee-viewport relative mt-10 w-full max-w-full py-3">
            {/* Soft Left & Right Edge Fades */}
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 left-0 z-10 w-8 sm:w-24 lg:w-36 bg-gradient-to-r from-[#FFF9EB] via-[#FFF9EB]/75 to-transparent"
            />
            <div
              aria-hidden="true"
              className="pointer-events-none absolute inset-y-0 right-0 z-10 w-8 sm:w-24 lg:w-36 bg-gradient-to-l from-[#FFF9EB] via-[#FFF9EB]/75 to-transparent"
            />

            <div className="review-marquee-track">
              {[0, 1].map((loopIndex) => (
                <div
                  key={loopIndex}
                  aria-hidden={loopIndex === 1}
                  className="flex shrink-0 items-stretch gap-4 sm:gap-5 pr-4 sm:pr-5"
                >
                  {marqueeReviews.map((review) => {
                    const matchedProduct = resolveReviewProduct(review);
                    const headline = getReviewHeadline(review);
                    return (
                      <article
                        key={`${loopIndex}-${review.id}`}
                        className="group flex w-[240px] sm:w-[272px] shrink-0 flex-col overflow-hidden rounded-[18px] border border-[#765B48]/14 bg-white shadow-xs transition-all duration-200 hover:-translate-y-1.5 hover:border-[#765B48]/28 hover:shadow-lg"
                      >
                        <button
                          type="button"
                          tabIndex={loopIndex === 1 ? -1 : 0}
                          onClick={() => openProductDetail(matchedProduct)}
                          className="flex h-full w-full flex-col text-left cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-[-2px] focus-visible:outline-[#765B48]"
                        >
                          <div className="relative aspect-square w-full overflow-hidden bg-[#FFF9EB]">
                            <SafeImage
                              src={matchedProduct.image}
                              alt={`${review.product} 고객 후기`}
                              variant="product"
                              fallbackTitle={matchedProduct.name}
                              fallbackGradient={matchedProduct.fallbackGradient}
                              className="h-full w-full object-cover transition-transform duration-300 ease-out group-hover:scale-[1.04]"
                            />
                          </div>

                          <div className="flex flex-1 flex-col justify-between p-4">
                            <div>
                              <h3 className="font-sans text-[15px] font-semibold leading-snug text-[#553F30] truncate">
                                {headline}
                              </h3>
                              <p className="mt-1.5 text-[14px] leading-[1.6] text-[#765B48] line-clamp-2 break-keep">
                                {review.quote}
                              </p>
                              <div className="mt-3 flex items-center justify-between gap-2">
                                <div
                                  aria-label={`별점 5점 만점에 ${review.ratingStars}점`}
                                  className="flex items-center gap-0.5 text-[14px] leading-none text-[#F4A623]"
                                >
                                  <span>{'★'.repeat(review.ratingStars)}</span>
                                  {review.ratingStars < 5 && (
                                    <span className="text-[#765B48]/25">
                                      {'★'.repeat(5 - review.ratingStars)}
                                    </span>
                                  )}
                                </div>
                                {!review.isUserCreated && (
                                  <span className="rounded-[6px] border border-[#765B48]/18 bg-[#FFF9EB] px-2 py-0.5 text-[11px] font-medium text-[#7E624D]">
                                    예시 후기
                                  </span>
                                )}
                              </div>
                            </div>

                            <div className="mt-3.5 flex items-center gap-2.5 border-t border-[#765B48]/10 pt-3">
                              <div className="h-8 w-8 shrink-0 overflow-hidden rounded-[8px] border border-[#765B48]/12 bg-[#FFF9EB]">
                                <SafeImage
                                  src={matchedProduct.image}
                                  alt={matchedProduct.name}
                                  variant="thumb"
                                  fallbackTitle={matchedProduct.name}
                                  fallbackGradient={matchedProduct.fallbackGradient}
                                  className="h-full w-full object-cover"
                                />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-medium text-[#553F30]">
                                  {review.product}
                                </div>
                                <div className="truncate text-[11px] text-[#7E624D] tabular-nums">
                                  {review.author} · {review.date}
                                </div>
                              </div>
                            </div>
                          </div>
                        </button>
                      </article>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>

          <div className="mx-auto max-w-[1200px] px-4 sm:px-6 lg:px-8">
            {/* Review Action Buttons: View All Reviews + Write Review */}
            <div className="mt-8 flex flex-wrap items-center justify-center gap-3">
              <button
                type="button"
                onClick={() => {
                  setReviewFilter('all');
                  setReviewsModalOpen(true);
                }}
                className="group inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[14px] border border-[#765B48]/22 bg-white px-8 py-3 text-sm font-semibold text-[#553F30] shadow-xs hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48]"
              >
                <span>리뷰 더 보기</span>
                <ChevronRight className="h-4 w-4 transition-transform duration-200 group-hover:translate-x-0.5" />
              </button>

              <button
                type="button"
                onClick={() => openReviewComposer()}
                className="inline-flex min-h-[46px] items-center justify-center gap-2 rounded-[14px] bg-[#765B48] px-7 py-3 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors duration-200 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48]"
              >
                <PenLine className="h-4 w-4" />
                <span>후기 작성하기</span>
              </button>
            </div>

            {/* Latest Live Customer-Written Reviews from Firestore (Editable by Owner) */}
            {dbReviews.length > 0 && (
              <div className="mt-10">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="rounded-[10px] bg-[#F3D1DC] px-2.5 py-0.5 text-[11px] font-bold text-[#553F30]">
                      NEW
                    </span>
                    <h3 className="text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                      방금 등록된 고객 후기 ({dbReviews.length}건)
                    </h3>
                  </div>
                  {dbReviews.length > 3 && (
                    <button
                      type="button"
                      onClick={() => {
                        setReviewFilter('all');
                        setReviewsModalOpen(true);
                      }}
                      className="text-xs font-semibold text-[#765B48] hover:text-[#553F30] underline underline-offset-4 cursor-pointer"
                    >
                      전체 보기
                    </button>
                  )}
                </div>

                <div className="feature-cards-grid mt-4 gap-5 lg:gap-6">
                  {dbReviews.slice(0, 3).map((review) => {
                    const isOwner = Boolean(user && review.userId === user.uid);
                    const isConfirming = confirmDeleteReviewId === review.id;
                    return (
                      <article
                        key={review.id}
                        className="flex flex-col justify-between rounded-[22px] border border-[#765B48]/18 bg-white/90 p-5 sm:p-6 shadow-xs"
                      >
                        <div>
                          <div className="flex items-center justify-between gap-2">
                            <span
                              aria-label={`별점 5점 만점에 ${review.ratingStars}점`}
                              className="text-sm tracking-wider text-[#E0A82E]"
                            >
                              {'★'.repeat(review.ratingStars)}
                              {'☆'.repeat(5 - review.ratingStars)}
                            </span>
                            <div className="flex items-center gap-1.5">
                              <span className="rounded-[9px] bg-[#F3D1DC]/80 px-2 py-0.5 text-[10px] font-bold text-[#553F30]">
                                NEW
                              </span>
                              <span className="text-xs font-medium text-[#7E624D] tabular-nums">
                                {review.rating}
                              </span>
                            </div>
                          </div>

                          <p className="mt-4 whitespace-pre-line text-[14.5px] leading-[1.78] text-[#553F30] break-keep">
                            “{review.quote}”
                          </p>
                        </div>

                        <div className="mt-5 border-t border-[#765B48]/12 pt-3.5">
                          <div className="flex items-center justify-between gap-2">
                            <div className="text-xs font-semibold text-[#553F30] truncate">
                              {review.author}{' '}
                              <span className="font-normal text-[#7E624D]">· {review.role}</span>
                            </div>
                            {isOwner && !isConfirming && (
                              <div className="flex items-center gap-1 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => openReviewEditor(review)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-[10px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-[11px] font-semibold text-[#765B48] hover:bg-[#F7E6A1] hover:text-[#553F30] transition-colors cursor-pointer"
                                >
                                  <Pencil className="h-3 w-3" />
                                  수정
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteReviewId(review.id)}
                                  className="inline-flex min-h-[30px] items-center gap-1 rounded-[10px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-[11px] font-semibold text-[#7E624D] hover:border-[#B91C1C]/35 hover:text-[#B91C1C] transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3 w-3" />
                                  삭제
                                </button>
                              </div>
                            )}
                          </div>

                          {isOwner && isConfirming && (
                            <div className="mt-2 flex items-center justify-between gap-2 rounded-[12px] bg-[#F3D1DC]/35 px-2.5 py-1.5 text-[11px]">
                              <span className="font-medium text-[#553F30]">이 후기를 삭제할까요?</span>
                              <div className="flex items-center gap-1">
                                <button
                                  type="button"
                                  disabled={deletingReviewId === review.id}
                                  onClick={() => handleDeleteReview(review.id)}
                                  className="min-h-[30px] rounded-[8px] bg-[#B91C1C] px-2.5 py-1 font-semibold text-white hover:bg-[#991B1B] cursor-pointer disabled:opacity-50"
                                >
                                  {deletingReviewId === review.id ? '삭제 중' : '삭제'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteReviewId(null)}
                                  className="min-h-[30px] rounded-[8px] border border-[#765B48]/20 bg-white px-2.5 py-1 font-semibold text-[#553F30] hover:bg-[#FFF9EB] cursor-pointer"
                                >
                                  취소
                                </button>
                              </div>
                            </div>
                          )}

                          <div className="mt-1.5 flex items-center justify-between text-[11px] text-[#7E624D]">
                            <span>구매 제품: {review.product}</span>
                            <span className="tabular-nums">{review.date}</span>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              </div>
            )}

          </div>
        </section>

        {/* SECTION 06: FREQUENTLY ASKED QUESTIONS (FAQ ACCORDION) */}
        <section
          id="faq"
          className="w-full max-w-full overflow-x-hidden border-t border-[#765B48]/12 bg-[#FFF9EB] py-16 sm:py-22"
        >
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
            <div className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#7E624D]">
                  자주 묻는 질문
                </div>
                <h2 className="mt-1 font-display text-[clamp(1.75rem,3vw,2.4rem)] text-[#553F30] [text-wrap:balance]">
                  슬라임 · 왁뿌볼 관리와 배송, 궁금한 점을 모았어요
                </h2>
                <p className="mt-2 text-sm sm:text-base text-[#765B48] break-keep">
                  녹았을 때 대처법부터 액티베이터 사용법, 왁뿌볼 보관 및 파손 교환까지 클릭해서 바로 확인해 보세요.
                </p>
              </div>

              {/* Interactive Category Filter Buttons */}
              <div
                role="tablist"
                aria-label="자주 묻는 질문 분류"
                className="flex max-w-full flex-wrap items-center gap-2 rounded-[16px] border border-[#765B48]/14 bg-[#F7E6A1]/35 p-1.5 self-start md:self-auto"
              >
                {(
                  [
                    { key: 'slime', label: '슬라임 관리' },
                    { key: 'wakppu', label: '왁뿌볼 · 안전' },
                    { key: 'shipping', label: '배송 · 교환' },
                  ] as const
                ).map((tab) => {
                  const active = faqCategory === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      role="tab"
                      aria-selected={active}
                      onClick={() => {
                        setFaqCategory(tab.key);
                        setOpenFaqId(null);
                      }}
                      className={`min-h-[44px] whitespace-nowrap shrink-0 rounded-[12px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48] ${
                        active
                          ? 'bg-[#765B48] text-[#FFF9EB]'
                          : 'text-[#765B48] hover:text-[#553F30] hover:bg-[#FFF9EB]/70'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Single-Surface Hairline-Divided Accordion */}
            <div className="mt-8 overflow-hidden rounded-[24px] border border-[#765B48]/15 bg-white/85 divide-y divide-[#765B48]/12">
              {filteredFaqs.map((item, idx) => {
                const isOpen = openFaqId === item.id;
                const buttonId = `faq-trigger-${item.id}`;
                const panelId = `faq-panel-${item.id}`;
                return (
                  <div key={item.id} className="transition-colors duration-150">
                    <h3 className="font-sans font-normal tracking-normal">
                      <button
                        id={buttonId}
                        type="button"
                        aria-expanded={isOpen}
                        aria-controls={panelId}
                        onClick={() => setOpenFaqId(isOpen ? null : item.id)}
                        className={`flex w-full min-h-[64px] items-center justify-between gap-4 px-5 py-4 sm:px-7 sm:py-5 text-left font-sans transition-colors duration-150 cursor-pointer focus-visible:outline-2 focus-visible:outline-inset focus-visible:outline-[#765B48] ${
                          isOpen ? 'bg-[#F7E6A1]/22' : 'hover:bg-[#FFF9EB]/80'
                        }`}
                      >
                        <div className="flex flex-col gap-1 sm:flex-row sm:items-baseline sm:gap-3.5 min-w-0">
                          <span className="text-xs font-medium text-[#7E624D] whitespace-nowrap shrink-0 tabular-nums">
                            0{idx + 1} · {item.categoryLabel}
                          </span>
                          <span className="text-[16px] sm:text-[15.5px] font-medium leading-[1.6] text-[#553F30] break-keep">
                            {item.question}
                          </span>
                        </div>
                        <ChevronDown
                          aria-hidden="true"
                          className={`h-5 w-5 shrink-0 text-[#765B48] transition-transform duration-200 ease-out ${
                            isOpen ? 'rotate-180 text-[#553F30]' : 'rotate-0'
                          }`}
                        />
                      </button>
                    </h3>

                    {isOpen && (
                      <div
                        id={panelId}
                        role="region"
                        aria-labelledby={buttonId}
                        className="bg-[#FFF9EB]/55 px-5 pt-1 pb-5 sm:px-7 sm:pb-6"
                      >
                        <div className="sm:pl-[92px] max-w-3xl space-y-3">
                          <p className="whitespace-pre-line text-sm sm:text-[15px] leading-[1.8] text-[#553F30] break-keep">
                            {item.answer}
                          </p>
                          {item.tip && (
                            <p className="pt-1 text-xs sm:text-[13px] leading-[1.7] text-[#765B48] break-keep">
                              <strong className="font-semibold text-[#553F30]">관리 팁 ·</strong>{' '}
                              {item.tip}
                            </p>
                          )}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })}
            </div>

            <div className="mt-5 flex flex-wrap items-center justify-between gap-2 px-1 text-xs text-[#7E624D]">
              <span>
                찾으시는 답변이 없다면 평일 10:00~17:00 고객센터(02-6480-9210 · 가상 정보) 또는 이메일로 편하게 문의해 주세요.
              </span>
              <a
                href="#information"
                className="font-semibold text-[#765B48] hover:text-[#553F30] underline underline-offset-4 whitespace-nowrap shrink-0"
              >
                상세 이용 안내 보기
              </a>
            </div>
          </div>
        </section>

        {/* SECTION 07: INFORMATION & FOOTER */}
        <section
          id="information"
          className="w-full max-w-full overflow-x-hidden border-t border-[#765B48]/15 bg-[#F7E6A1]/22 pt-14 pb-10"
        >
          <div className="mx-auto w-full max-w-[1200px] px-4 sm:px-6 lg:px-8">
            <div className="mb-8">
              <span className="text-xs font-semibold text-[#7E624D]">안내 사항</span>
              <h2 className="mt-1 font-display text-2xl text-[#553F30]">
                슬라임 케어 · 안전 인증 및 이용 안내
              </h2>
            </div>

            {/* Interactive Slime Emergency Care Guide + Parent-Trusted KC Safety Panel */}
            <div className="mb-8 grid grid-cols-1 gap-6 min-[1025px]:grid-cols-12">
              {/* 1) Melted vs Hard Slime Emergency Care Guide */}
              <div className="min-w-0 rounded-[24px] border border-[#765B48]/15 bg-[#FFF9EB] p-5 md:p-7 min-[1025px]:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="min-w-0">
                    <span className="text-xs font-semibold text-[#7E624D]">
                      계절·온도별 1분 되살리기
                    </span>
                    <h3 className="mt-0.5 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                      슬라임 응급처치 가이드
                    </h3>
                  </div>

                  <div
                    role="tablist"
                    aria-label="슬라임 상태별 해결 방법"
                    className="inline-flex max-w-full flex-wrap items-center gap-2 rounded-[14px] border border-[#765B48]/15 bg-[#F7E6A1]/35 p-1.5"
                  >
                    <button
                      type="button"
                      role="tab"
                      aria-selected={slimeCareMode === 'melted'}
                      onClick={() => setSlimeCareMode('melted')}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[11px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                        slimeCareMode === 'melted'
                          ? 'bg-[#765B48] text-[#FFF9EB] shadow-xs'
                          : 'text-[#765B48] hover:text-[#553F30]'
                      }`}
                    >
                      <Sun className="h-4 w-4" />
                      <span>녹았을 때</span>
                    </button>
                    <button
                      type="button"
                      role="tab"
                      aria-selected={slimeCareMode === 'hard'}
                      onClick={() => setSlimeCareMode('hard')}
                      className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[11px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                        slimeCareMode === 'hard'
                          ? 'bg-[#765B48] text-[#FFF9EB] shadow-xs'
                          : 'text-[#765B48] hover:text-[#553F30]'
                      }`}
                    >
                      <Snowflake className="h-4 w-4" />
                      <span>딱딱할 때</span>
                    </button>
                  </div>
                </div>

                {slimeCareMode === 'melted' ? (
                  <div className="mt-5 space-y-4">
                    <p className="rounded-[14px] bg-[#F6C6AD]/25 px-4 py-3 text-sm leading-[1.65] text-[#553F30] break-keep">
                      <strong className="font-semibold">슬라임이 녹았을 때 (끈적거릴 때):</strong>{' '}
                      여름철이나 실내 열기로 묽어졌다면 찬물로 손을 깨끗이 씻은 뒤, 동봉된 전용 액티베이터를 1~2방울씩 나눠 넣으며 천천히 반죽해 주세요. 서늘한 곳에 10분 정도 두면 다시 쫀쫀해집니다.
                    </p>
                    <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 01</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          찬물로 손 세척
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          찬물로 손을 깨끗이 씻어 손 온도를 낮춰 주면 끈적임이 크게 줄어듭니다.
                        </p>
                      </li>
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 02</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          액티베이터 1~2방울
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          동봉된 전용 액티베이터를 1~2방울씩 나눠 넣으며 천천히 반죽해 주세요.
                        </p>
                      </li>
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 03</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          서늘한 곳 10분 휴식
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          서늘한 곳에 10분 정도 두면 다시 쫀쫀해집니다.
                        </p>
                      </li>
                    </ol>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#765B48]/10 pt-3.5">
                      <span className="text-xs sm:text-sm text-[#7E624D] break-keep">
                        동봉된 기본 액티베이터 외에 넉넉한 리필이 필요하신가요?
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const activator = CARE_ADDON_PRODUCTS.find(
                            (p) => p.id === 'addon-activator'
                          );
                          if (activator) handleAddToCart(activator, false);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[#765B48]/20 bg-[#F7E6A1]/65 px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Droplets className="h-4 w-4" />
                        <span>액티베이터 리필 담기 (1,500원)</span>
                      </button>
                    </div>
                  </div>
                ) : (
                  <div className="mt-5 space-y-4">
                    <p className="rounded-[14px] bg-[#E6F3FA]/75 px-4 py-3 text-sm leading-[1.65] text-[#553F30] break-keep">
                      <strong className="font-semibold">슬라임이 딱딱할 때 (끊어질 때):</strong>{' '}
                      겨울철 낮은 기온으로 굳었다면 뚜껑을 닫은 채 실온에서 30분~1시간 정도 자연 해동한 뒤 따뜻한 손으로 천천히 주물러 주세요. 그래도 뻑뻑하다면 글리세린을 1~2방울씩 섞어 주면 금방 말랑해집니다.
                    </p>
                    <ol className="grid grid-cols-1 gap-3 sm:grid-cols-3">
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 01</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          실온 30분~1시간 해동
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          뚜껑을 닫은 채 실온에서 30분~1시간 정도 자연 해동해 주세요.
                        </p>
                      </li>
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 02</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          따뜻한 손으로 반죽
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          해동 후 따뜻한 손으로 천천히 주물러 주세요.
                        </p>
                      </li>
                      <li className="rounded-[16px] border border-[#765B48]/12 bg-white/85 p-3.5">
                        <span className="text-xs font-bold tracking-[0.04em] text-[#7E624D]">STEP 03</span>
                        <div className="mt-1 text-sm font-semibold text-[#553F30]">
                          글리세린 1~2방울
                        </div>
                        <p className="mt-1 text-sm sm:text-xs leading-[1.6] text-[#765B48] break-keep">
                          그래도 뻑뻑하다면 글리세린을 1~2방울씩 섞어 주면 금방 말랑해집니다.
                        </p>
                      </li>
                    </ol>
                    <div className="flex flex-wrap items-center justify-between gap-3 border-t border-[#765B48]/10 pt-3.5">
                      <span className="text-xs sm:text-sm text-[#7E624D] break-keep">
                        겨울철·장기간 보관 시 딱딱함을 부드럽게 풀어주는 전용 케어
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const glycerin = CARE_ADDON_PRODUCTS.find(
                            (p) => p.id === 'addon-glycerin'
                          );
                          if (glycerin) handleAddToCart(glycerin, false);
                        }}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[12px] border border-[#765B48]/20 bg-[#F7E6A1]/65 px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer whitespace-nowrap"
                      >
                        <Sparkles className="h-4 w-4" />
                        <span>소프트 글리세린 담기 (1,500원)</span>
                      </button>
                    </div>
                  </div>
                )}
              </div>

              {/* 2) Parent-Trusted KC Safety & Recommended Age Panel */}
              <div className="flex flex-col justify-between rounded-[24px] border border-[#765B48]/15 bg-[#FFF9EB] p-5 md:p-7 min-[1025px]:col-span-5">
                <div>
                  <div className="flex items-center justify-between gap-2">
                    <div>
                      <span className="text-[11px] font-semibold text-[#7E624D]">
                        부모님도 안심하는 안전 기준
                      </span>
                      <h3 className="mt-0.5 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                        KC 안전 기준 · 권장 연령 안내
                      </h3>
                    </div>
                    <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-[#D8EFE5]/75 text-[#2E6248]">
                      <ShieldCheck className="h-5 w-5" />
                    </div>
                  </div>

                  {/* Key Cert & Age Strip */}
                  <div className="mt-4 grid grid-cols-2 gap-2.5">
                    <div className="rounded-[14px] border border-[#765B48]/12 bg-[#F7E6A1]/30 px-3.5 py-2.5">
                      <div className="text-[11px] font-medium text-[#7E624D]">
                        KC 안전확인 번호 (예시)
                      </div>
                      <div className="mt-0.5 text-xs sm:text-sm font-bold text-[#553F30] tabular-nums">
                        CB064R1824-6001
                      </div>
                    </div>
                    <div className="rounded-[14px] border border-[#765B48]/12 bg-[#F3D1DC]/35 px-3.5 py-2.5">
                      <div className="text-[11px] font-medium text-[#7E624D]">
                        권장 사용 연령
                      </div>
                      <div className="mt-0.5 text-xs sm:text-sm font-bold text-[#553F30]">
                        만 8세 이상 권장
                      </div>
                    </div>
                  </div>

                  <ul className="mt-4 space-y-2.5 text-xs sm:text-sm leading-[1.6] text-[#765B48]">
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#2E6248]" />
                      <span className="break-keep">
                        <strong className="font-semibold text-[#553F30]">안전 기준 준수 안내 (예시):</strong>{' '}
                        어린이제품 안전특별법의 유해물질·붕소 기준과 화장품 등급 향료 사용을 전제로 구성한 시연용 안전 안내입니다.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0 text-[#B4536F]" />
                      <span className="break-keep">
                        <strong className="font-semibold text-[#553F30]">섭취 금지 · 보호자 지도:</strong>{' '}
                        만 3세 미만 영유아 사용을 금지하며, 만 8세 미만 어린이는 반드시 보호자와 함께 사용해 주세요.
                      </span>
                    </li>
                    <li className="flex items-start gap-2">
                      <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0 text-[#765B48]" />
                      <span className="break-keep">
                        <strong className="font-semibold text-[#553F30]">위생 &amp; 세탁 팁:</strong>{' '}
                        놀이 전후 손을 씻고, 옷이나 침구에 묻었을 때는 따뜻한 물과 식초 소량으로 부드럽게 녹여 닦아낼 수 있어요.
                      </span>
                    </li>
                  </ul>
                </div>
              </div>
            </div>

            <div className="grid grid-cols-1 gap-5 min-[1025px]:grid-cols-4 min-[1025px]:items-stretch">
              <div className="flex flex-col gap-5 min-[1025px]:col-span-3">
                <div className="grid grid-cols-1 gap-5 min-[601px]:grid-cols-3">
                  <div className="rounded-[20px] border border-[#765B48]/12 bg-[#FFF9EB] p-5">
                    <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">상품 정보 안내</h3>
                    <ul className="mt-2.5 space-y-1.5 text-sm leading-[1.55] text-[#765B48] break-keep">
                      <li>품명: 수제 슬라임 4종 · 왁뿌볼 3종 / 세트</li>
                      <li>규격: 슬라임 150ml · 왁뿌볼 약 6.5cm</li>
                      <li>재질: PVA, 화장품용 향료, 정제 왁스 &amp; 실리콘</li>
                      <li>제조국: 대한민국 (말랑상점)</li>
                    </ul>
                  </div>

                  <div className="rounded-[20px] border border-[#765B48]/12 bg-[#FFF9EB] p-5">
                    <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">배송 및 교환 안내</h3>
                    <ul className="mt-2.5 space-y-1.5 text-sm leading-[1.55] text-[#765B48] break-keep">
                      <li>배송비: 3,000원 (30,000원 이상 무료)</li>
                      <li>배송 기간: 주문 후 2~3일 소요 (주말·공휴일 제외)</li>
                      <li>교환/반품: 수령 후 7일 이내 (미개봉 상태)</li>
                      <li>파손 및 오배송 시 100% 무상 재발송</li>
                    </ul>
                  </div>

                  <div className="rounded-[20px] border border-[#765B48]/12 bg-[#FFF9EB] p-5">
                    <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">사용 시 주의 사항</h3>
                    <ul className="mt-2.5 space-y-1.5 text-sm leading-[1.55] text-[#765B48] break-keep">
                      <li>권장 사용 연령: 만 8세 이상</li>
                      <li>절대 먹거나 입에 넣지 마세요.</li>
                      <li>사용 전·후 흐르는 물에 손을 씻어 주세요.</li>
                      <li>직사광선을 피해 서늘한 곳에 밀봉 보관하세요.</li>
                    </ul>
                  </div>
                </div>

                {/* Credits: AI usage, creator-made visuals, and demo notices */}
                <div className="flex flex-1 flex-col justify-center rounded-[20px] border border-[#765B48]/14 bg-[#FFF9EB] px-5 py-4">
                  <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-[#765B48]/12 pb-2.5">
                    <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">Credits</h3>
                    <span className="text-[13px] font-medium text-[#7E624D]">
                      제작 및 이미지 출처 안내
                    </span>
                  </div>
                  <div className="mt-3 grid grid-cols-1 gap-4 min-[601px]:grid-cols-3 text-sm leading-[1.6] text-[#765B48]">
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#553F30]">AI 도구 활용</div>
                      <p className="mt-1 text-sm leading-[1.6] text-[#765B48] break-keep">
                        웹사이트 기획 보조, 프론트엔드 코드 구현 및 상품 연출 이미지 제작 과정에 AI 도구를 활용했습니다.
                      </p>
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#553F30]">직접 제작한 이미지 · 디자인</div>
                      <p className="mt-1 text-sm leading-[1.6] text-[#765B48] break-keep">
                        브랜드 콘셉트, 페이지 구성, 인터랙션 그래픽 및 상품 이미지 연출(WebP 최적화)은 제작자가 직접 기획하고 만들었습니다.
                      </p>
                    </div>
                    <div className="min-w-0">
                      <div className="text-sm font-semibold text-[#553F30]">예시·가상 정보 안내</div>
                      <p className="mt-1 text-sm leading-[1.6] text-[#765B48] break-keep">
                        본 사이트의 기본 리뷰는 예시 후기이며, KC 안전확인 번호·사업자 정보·통신판매업 신고번호·전화번호·이메일은 프로젝트 시연용 가상 정보입니다.
                      </p>
                    </div>
                  </div>
                </div>
              </div>

              <div className="flex h-full flex-col justify-between rounded-[20px] border border-[#765B48]/12 bg-[#FFF9EB] p-5 min-[1025px]:col-span-1">
                <div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">고객센터 정보</h3>
                    <span className="rounded-[8px] border border-[#765B48]/18 bg-white/80 px-2 py-0.5 text-xs font-medium text-[#7E624D]">
                      가상 정보
                    </span>
                  </div>
                  <ul className="mt-2.5 space-y-1.5 text-sm leading-[1.6] text-[#765B48] break-keep">
                    <li>상호명: 말랑상점 (MALLANG SHOP)</li>
                    <li>대표자: 윤하늘 (가상 정보)</li>
                    <li>사업자등록번호: 314-86-02941 (가상 정보)</li>
                    <li>통신판매업신고: 제2026-서울마포-0814호 (가상 정보)</li>
                    <li>
                      전화번호: 02-6480-9210 (가상 정보)
                      <br />
                      이메일: hello@mallangshop.kr (가상 정보)
                    </li>
                    <li>
                      운영 시간: 평일 10:00 ~ 17:00
                      <br />
                      (점심 12:30 ~ 13:30 / 주말·공휴일 휴무)
                    </li>
                  </ul>
                </div>
                <p className="mt-3 border-t border-[#765B48]/12 pt-2.5 text-[13px] leading-[1.6] text-[#7E624D] break-keep">
                  ※ 위 통신판매업 번호, 전화번호, 이메일 등은 실제 사업자 정보가 아닌 시연용 가상 정보입니다.
                </p>
              </div>
            </div>

            <footer className="mt-10 w-full max-w-full flex flex-col items-start justify-between gap-4 border-t border-[#765B48]/15 pt-8 sm:flex-row sm:items-center">
              <div className="flex flex-wrap items-center gap-3">
                <span className="font-display text-xl text-[#553F30]">말랑상점</span>
                <span className="text-xs text-[#7E624D]">
                  수제 슬라임 &amp; 왁뿌볼 상점
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-[#765B48]">
                <a href="#hero" className="py-1 hover:underline underline-offset-4">
                  맨 위로
                </a>
                <a href="#collection" className="py-1 hover:underline underline-offset-4">
                  전체 제품
                </a>
                <a href="#review" className="py-1 hover:underline underline-offset-4">
                  후기
                </a>
                <a href="#faq" className="py-1 hover:underline underline-offset-4">
                  자주 묻는 질문
                </a>
                <span>© 2026 말랑상점. All rights reserved.</span>
              </div>
            </footer>
          </div>
        </section>
      </main>

      {/* Interactive Cart, Checkout, Payment History & Live Delivery Drawer */}
      {cartOpen && (
        <div
          className="fixed inset-0 z-[70] flex justify-end bg-[#553F30]/35 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label="장바구니 및 결제 · 배송 조회"
        >
          <div
            className="fixed inset-0"
            onClick={() => setCartOpen(false)}
            aria-hidden="true"
          />
          <aside className="relative z-10 flex h-dvh w-full max-w-full sm:max-w-md flex-col bg-[#FFF9EB] text-[#765B48] shadow-2xl border-l border-[#765B48]/15">
            <div className="border-b border-[#765B48]/15 px-5 sm:px-6 pt-4 pb-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <h2 className="text-xl font-bold tracking-[-0.02em] text-[#553F30] truncate">
                    {drawerTab === 'cart'
                      ? `내 장바구니 (${totalItems})`
                      : user
                        ? `결제 내역 · 실시간 배송 (${orders.length})`
                        : '결제 내역 · 실시간 배송'}
                  </h2>
                  <p className="text-xs text-[#7E624D] break-keep">
                    {drawerTab === 'cart'
                      ? freeShippingRemaining > 0
                        ? `${formatKRW(freeShippingRemaining)} 추가 시 무료 배송 적용`
                        : '무료 배송 혜택이 적용되었습니다!'
                      : !user
                        ? '로그인하시면 결제 내역과 실시간 배송을 확인하실 수 있어요.'
                        : orders.length > 0
                          ? '주문 제작부터 도착까지 실시간 배송 현황을 확인하세요.'
                          : '주문 완료 후 결제 영수증과 배송 현황이 표시됩니다.'}
                  </p>
                </div>
                <button
                  type="button"
                  aria-label="창 닫기"
                  onClick={() => setCartOpen(false)}
                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[#765B48]/20 hover:bg-[#F7E6A1] cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              <div
                role="tablist"
                aria-label="장바구니 및 결제 배송 탭"
                className="mt-3 grid grid-cols-2 gap-2 rounded-[16px] bg-[#F7E6A1]/35 p-1.5 border border-[#765B48]/12"
              >
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'cart'}
                  onClick={() => setDrawerTab('cart')}
                  className={`flex items-center justify-center gap-1.5 min-h-[44px] rounded-[12px] text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                    drawerTab === 'cart'
                      ? 'bg-[#765B48] text-[#FFF9EB] shadow-xs'
                      : 'text-[#765B48] hover:text-[#553F30]'
                  }`}
                >
                  <ShoppingBag className="h-4 w-4" />
                  <span>장바구니 ({totalItems})</span>
                </button>
                <button
                  type="button"
                  role="tab"
                  aria-selected={drawerTab === 'orders'}
                  onClick={() => setDrawerTab('orders')}
                  className={`flex items-center justify-center gap-1.5 min-h-[44px] rounded-[12px] text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                    drawerTab === 'orders'
                      ? 'bg-[#765B48] text-[#FFF9EB] shadow-xs'
                      : 'text-[#765B48] hover:text-[#553F30]'
                  }`}
                >
                  <Truck className="h-4 w-4" />
                  <span>
                    {(user || activeGuestLookupKey) && orders.length > 0
                      ? `결제 · 배송 (${orders.length})`
                      : '결제 · 배송'}
                  </span>
                </button>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-6 py-5 space-y-5">
              {drawerTab === 'orders' ? (
                !user && !activeGuestLookupKey ? (
                  <div className="space-y-4">
                    {/* Guest Order Lookup Card (Phone + 4-digit PIN) */}
                    <form
                      onSubmit={handleGuestOrderLookup}
                      className="rounded-[24px] border border-[#765B48]/18 bg-white/90 p-6 shadow-xs space-y-4"
                    >
                      <div className="flex items-center gap-3">
                        <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F7E6A1] text-[#553F30] border border-[#765B48]/15">
                          <Lock className="h-5 w-5" />
                        </div>
                        <div>
                          <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                            비회원 결제 · 배송 조회
                          </h3>
                          <p className="mt-0.5 text-xs text-[#765B48] break-keep">
                            주문 시 입력한 연락처와 숫자 4자리로 바로 확인할 수 있어요.
                          </p>
                        </div>
                      </div>

                      <div className="space-y-3">
                        <div>
                          <label
                            htmlFor="guest-lookup-phone"
                            className="block text-xs font-medium text-[#765B48] mb-1"
                          >
                            주문 시 입력한 연락처
                          </label>
                          <input
                            id="guest-lookup-phone"
                            type="tel"
                            maxLength={13}
                            value={guestLookupPhone}
                            onChange={(e) =>
                              setGuestLookupPhone(formatKoreanPhoneInput(e.target.value))
                            }
                            placeholder="010-0000-0000"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB]/60 px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:bg-white focus:outline-none"
                          />
                        </div>

                        <div>
                          <label
                            htmlFor="guest-lookup-pin"
                            className="block text-xs font-medium text-[#765B48] mb-1"
                          >
                            조회용 비밀번호 (숫자 4자리)
                          </label>
                          <input
                            id="guest-lookup-pin"
                            type="password"
                            inputMode="numeric"
                            maxLength={4}
                            autoComplete="off"
                            value={guestLookupPin}
                            onChange={(e) =>
                              setGuestLookupPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                            }
                            placeholder="숫자 4자리 입력"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB]/60 px-3.5 py-2.5 text-sm tracking-[0.25em] text-[#553F30] placeholder:tracking-normal placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:bg-white focus:outline-none tabular-nums"
                          />
                        </div>
                      </div>

                      {guestLookupError && (
                        <p role="alert" className="text-xs font-medium text-[#B91C1C] break-keep">
                          {guestLookupError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={guestLookupLoading}
                        className="inline-flex min-h-[46px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#F7E6A1] border border-[#765B48]/25 px-5 py-2.5 text-sm font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        <Truck className="h-4 w-4" />
                        <span>
                          {guestLookupLoading ? '주문 내역 찾는 중...' : '비회원 결제 · 배송 조회하기'}
                        </span>
                      </button>
                    </form>

                    {/* Member Login Option */}
                    <div className="rounded-[22px] border border-[#765B48]/14 bg-[#F7E6A1]/22 px-5 py-5 text-center">
                      <p className="text-xs font-semibold text-[#553F30]">
                        회원으로 주문하셨나요?
                      </p>
                      <p className="mt-1 text-[11px] leading-[1.6] text-[#765B48] break-keep">
                        Google 로그인하면 별도 번호 입력 없이 모든 주문과 찜 목록을 바로 확인할 수 있어요.
                      </p>

                      {authError && (
                        <p role="alert" className="mt-2.5 text-xs font-medium text-[#B91C1C]">
                          {authError}
                        </p>
                      )}

                      <div className="mt-4 flex flex-col gap-2.5">
                        <button
                          type="button"
                          onClick={handleGoogleSignIn}
                          disabled={authLoading}
                          className="inline-flex min-h-[44px] w-full items-center justify-center gap-2 rounded-[14px] bg-[#765B48] px-4 py-2.5 text-sm sm:text-xs font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                        >
                          <LogIn className="h-4 w-4" />
                          <span>
                            {authLoading ? '로그인 창 여는 중...' : 'Google 계정으로 로그인하기'}
                          </span>
                        </button>

                        <button
                          type="button"
                          onClick={() => setDrawerTab('cart')}
                          className="inline-flex min-h-[44px] w-full items-center justify-center rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB] px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#F7E6A1]/60 transition-colors cursor-pointer"
                        >
                          장바구니로 돌아가기
                        </button>
                      </div>
                    </div>
                  </div>
                ) : orders.length === 0 || !activeOrder ? (
                  <div className="py-12 text-center">
                    <Package className="mx-auto h-12 w-12 text-[#7E624D]/70" />
                    <p className="mt-4 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                      아직 결제된 주문이 없어요
                    </p>
                    <p className="mt-1.5 text-sm text-[#7E624D] break-keep">
                      장바구니에서 주문을 완료하면 결제 영수증과 실시간 배달 현황을 바로 확인하실 수 있습니다.
                    </p>
                    <div className="mt-6 flex flex-col gap-2.5 items-center">
                      <button
                        type="button"
                        onClick={() => setDrawerTab('cart')}
                        className="inline-flex min-h-[44px] items-center justify-center rounded-[16px] bg-[#F7E6A1] border border-[#765B48]/25 px-6 py-2.5 text-sm font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                      >
                        장바구니로 이동하기
                      </button>
                    </div>
                  </div>
                ) : (
                  (() => {
                    const delivery = getOrderDeliveryProgress(activeOrder);
                    const paidTimeStr = new Date(activeOrder.createdAt).toLocaleString('ko-KR', {
                      month: 'long',
                      day: 'numeric',
                      hour: '2-digit',
                      minute: '2-digit',
                      second: '2-digit',
                    });

                    return (
                      <div className="space-y-5">
                        {!user && activeGuestLookupKey && (
                          <div className="flex items-center justify-between gap-3 rounded-[16px] border border-[#765B48]/16 bg-[#F7E6A1]/35 px-4 py-3 text-xs">
                            <div className="min-w-0">
                              <div className="font-semibold text-[#553F30] truncate">
                                비회원 주문 조회 중 ({activeGuestPhoneLabel})
                              </div>
                              <div className="mt-0.5 text-[11px] text-[#765B48]">
                                연락처와 숫자 4자리로 언제든 다시 확인할 수 있어요.
                              </div>
                            </div>
                            <button
                              type="button"
                              onClick={handleResetGuestLookup}
                              className="shrink-0 min-h-[44px] rounded-[10px] border border-[#765B48]/20 bg-[#FFF9EB] px-3 py-1.5 text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                            >
                              조회 닫기
                            </button>
                          </div>
                        )}

                        {orders.length > 1 && (
                          <div>
                            <div className="mb-2 text-xs font-semibold text-[#7E624D]">
                              최근 주문 선택 ({orders.length}건)
                            </div>
                            <div className="flex gap-2 overflow-x-auto pb-1">
                              {orders.map((ord) => {
                                const isSelected = ord.id === activeOrder.id;
                                return (
                                  <button
                                    key={ord.id}
                                    type="button"
                                    onClick={() => setSelectedOrderId(ord.id)}
                                    className={`shrink-0 rounded-[12px] border px-3 py-2 text-left text-xs transition-colors cursor-pointer ${
                                      isSelected
                                        ? 'border-[#765B48] bg-[#765B48] text-[#FFF9EB]'
                                        : 'border-[#765B48]/18 bg-white/80 text-[#553F30] hover:bg-[#F7E6A1]/50'
                                    }`}
                                  >
                                    <div className="font-semibold tabular-nums">{ord.orderNo}</div>
                                    <div
                                      className={`mt-0.5 tabular-nums ${
                                        isSelected ? 'text-[#F7E6A1]' : 'text-[#7E624D]'
                                      }`}
                                    >
                                      {formatKRW(ord.total)}
                                    </div>
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )}

                        {/* Live Delivery Tracking Card */}
                        <div className="rounded-[20px] border border-[#765B48]/18 bg-white/85 p-5 shadow-xs">
                          <div className="flex items-start justify-between gap-3">
                            <div>
                              <div className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#7E624D]">
                                <Truck className="h-3.5 w-3.5 text-[#765B48]" />
                                <span>실시간 배달 현황</span>
                              </div>
                              <h3 className="mt-1 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                                {delivery.currentStage.title}
                              </h3>
                              <p className="mt-1 text-xs leading-[1.6] text-[#765B48] break-keep">
                                {delivery.currentStage.description}
                              </p>
                            </div>
                            <span
                              className={`shrink-0 rounded-[12px] px-2.5 py-1 text-xs font-semibold ${
                                delivery.stageIdx === 4
                                  ? 'bg-[#E3F1DF] text-[#2E6235]'
                                  : 'bg-[#F7E6A1] text-[#553F30]'
                              }`}
                            >
                              {delivery.stageIdx === 4 ? '도착 완료' : '실시간 진행 중'}
                            </span>
                          </div>

                          {/* Visual Moving Route Progress */}
                          <div className="mt-4 rounded-[16px] bg-[#FFF9EB] p-3.5 border border-[#765B48]/12">
                            <div className="flex items-center justify-between text-[11px] font-medium text-[#7E624D]">
                              <span>마포 작업실</span>
                              <span className="font-semibold text-[#553F30] tabular-nums">
                                {delivery.progressPct}%
                              </span>
                              <span>배송지</span>
                            </div>

                            <div className="relative mt-2.5 h-2.5 w-full rounded-full bg-[#765B48]/12">
                              <div
                                className="h-full rounded-full bg-gradient-to-r from-[#F6C6AD] to-[#765B48] transition-all duration-700"
                                style={{ width: `${delivery.progressPct}%` }}
                              />
                              <div
                                className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 flex h-6 w-6 items-center justify-center rounded-full border border-[#765B48]/30 bg-[#F7E6A1] shadow-xs transition-all duration-700"
                                style={{ left: `${Math.min(96, Math.max(6, delivery.progressPct))}%` }}
                              >
                                <Truck className="h-3.5 w-3.5 text-[#553F30]" />
                              </div>
                            </div>

                            <div className="mt-3 flex items-center justify-between gap-2 text-xs text-[#765B48]">
                              <span className="inline-flex items-center gap-1 truncate">
                                <MapPin className="h-3.5 w-3.5 shrink-0 text-[#B4536F]" />
                                <span className="truncate">{delivery.currentStage.location}</span>
                              </span>
                              {delivery.stageIdx < 4 ? (
                                <span className="inline-flex items-center gap-1 shrink-0 text-[11px] text-[#7E624D] tabular-nums">
                                  <Clock className="h-3 w-3" />
                                  {formatEstimatedDeliveryRange(activeOrder.createdAt)} 도착 예정
                                </span>
                              ) : (
                                <span className="shrink-0 text-[11px] font-semibold text-[#2E6235]">
                                  전달 완료
                                </span>
                              )}
                            </div>
                          </div>

                          {/* Courier & Tracking Info + Step Timeline */}
                          <div className="mt-3 space-y-1.5 rounded-[12px] bg-[#F6C6AD]/20 px-3 py-2.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#7E624D]">말랑상점 안심 택배 운송장</span>
                              <button
                                type="button"
                                onClick={() =>
                                  handleCopyText(activeOrder.trackingNo, '운송장 번호')
                                }
                                aria-label="운송장 번호 복사"
                                className="inline-text-btn inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 font-semibold text-[#553F30] tabular-nums hover:bg-[#F7E6A1]/70 transition-colors cursor-pointer"
                              >
                                <span>{activeOrder.trackingNo}</span>
                                <Copy className="h-3 w-3 text-[#7E624D]" />
                              </button>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#7E624D]">예상 배송 기간</span>
                              <span className="font-medium text-[#553F30] tabular-nums">
                                2~3일 소요 ({formatEstimatedDeliveryRange(activeOrder.createdAt)})
                              </span>
                            </div>
                          </div>

                          <ol className="mt-4 space-y-3">
                            {DELIVERY_STAGES.map((step, idx) => {
                              const isCompleted = idx < delivery.stageIdx || (idx === 4 && delivery.stageIdx === 4);
                              const isCurrent = idx === delivery.stageIdx && delivery.stageIdx < 4;
                              const isReached = idx <= delivery.stageIdx;

                              return (
                                <li key={step.id} className="flex items-start gap-3">
                                  <div className="relative flex flex-col items-center pt-0.5">
                                    <span
                                      className={`flex h-5 w-5 items-center justify-center rounded-full border text-[10px] font-bold transition-colors ${
                                        isCompleted
                                          ? 'border-[#765B48] bg-[#765B48] text-[#FFF9EB]'
                                          : isCurrent
                                            ? 'border-[#765B48] bg-[#F7E6A1] text-[#553F30] ring-4 ring-[#F7E6A1]/60'
                                            : 'border-[#765B48]/25 bg-[#FFF9EB] text-[#7E624D]/70'
                                      }`}
                                    >
                                      {isCompleted ? (
                                        <Check className="h-3 w-3" />
                                      ) : (
                                        idx + 1
                                      )}
                                    </span>
                                    {idx < DELIVERY_STAGES.length - 1 && (
                                      <span
                                        className={`mt-1 h-5 w-0.5 rounded-full ${
                                          idx < delivery.stageIdx
                                            ? 'bg-[#765B48]'
                                            : 'bg-[#765B48]/15'
                                        }`}
                                      />
                                    )}
                                  </div>
                                  <div className="flex-1 pb-1">
                                    <div className="flex items-center justify-between gap-2">
                                      <span
                                        className={`text-xs font-semibold ${
                                          isReached ? 'text-[#553F30]' : 'text-[#7E624D]'
                                        }`}
                                      >
                                        {step.title}
                                      </span>
                                      <span
                                        className={`text-[11px] tabular-nums shrink-0 ${
                                          isReached ? 'font-medium text-[#553F30]' : 'text-[#7E624D]'
                                        }`}
                                      >
                                        {formatDeliveryStepSchedule(
                                          activeOrder.createdAt,
                                          step.id,
                                          step.actionLabel,
                                          isReached
                                        )}
                                      </span>
                                    </div>
                                    <p
                                      className={`mt-0.5 text-[11px] leading-[1.45] break-keep ${
                                        isReached ? 'text-[#765B48]' : 'text-[#7E624D]/70'
                                      }`}
                                    >
                                      {step.location}
                                    </p>
                                  </div>
                                </li>
                              );
                            })}
                          </ol>

                          {delivery.stageIdx < 4 && (
                            <button
                              type="button"
                              onClick={() => handleAdvanceOrderStep(activeOrder.id)}
                              className="mt-3 w-full min-h-[44px] rounded-[12px] border border-[#765B48]/20 bg-[#FFF9EB] py-2.5 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#F7E6A1] transition-colors cursor-pointer"
                            >
                              다음 배송 단계 바로 확인하기
                            </button>
                          )}
                        </div>

                        {/* Payment Receipt Card */}
                        <div className="rounded-[20px] border border-[#765B48]/18 bg-[#FFF9EB] p-5 space-y-4">
                          <div className="flex items-center justify-between border-b border-[#765B48]/12 pb-3">
                            <div className="flex items-center gap-2">
                              <Receipt className="h-4 w-4 text-[#765B48]" />
                              <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                                결제 내역 영수증
                              </h3>
                            </div>
                            <span className="rounded-[10px] bg-[#F3D1DC]/60 px-2.5 py-0.5 text-[11px] font-semibold text-[#553F30]">
                              결제 완료
                            </span>
                          </div>

                          <div className="space-y-1.5 text-xs">
                            <div className="flex items-center justify-between gap-2">
                              <span className="text-[#7E624D]">주문 번호</span>
                              <button
                                type="button"
                                onClick={() => handleCopyText(activeOrder.orderNo, '주문 번호')}
                                aria-label="주문 번호 복사"
                                className="inline-text-btn inline-flex items-center gap-1 rounded-[8px] px-1.5 py-0.5 font-semibold text-[#553F30] tabular-nums hover:bg-[#F7E6A1]/70 transition-colors cursor-pointer"
                              >
                                <span>{activeOrder.orderNo}</span>
                                <Copy className="h-3 w-3 text-[#7E624D]" />
                              </button>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#7E624D]">결제 일시</span>
                              <span className="text-[#553F30] tabular-nums">{paidTimeStr}</span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#7E624D]">결제 수단</span>
                              <span className="inline-flex items-center gap-1 font-medium text-[#553F30]">
                                <CreditCard className="h-3.5 w-3.5 text-[#765B48]" />
                                {activeOrder.paymentMethod}
                              </span>
                            </div>
                          </div>

                          {/* Purchased Items Breakdown */}
                          <div className="space-y-2.5 border-t border-[#765B48]/12 pt-3">
                            <div className="text-xs font-semibold text-[#7E624D]">
                              주문 상품 ({activeOrder.items.reduce((acc, it) => acc + it.quantity, 0)}개)
                            </div>
                            {activeOrder.items.map((item) => (
                              <div
                                key={`${activeOrder.id}-${item.productId}`}
                                className="flex items-center gap-3 rounded-[14px] bg-white/80 p-2.5 border border-[#765B48]/10"
                              >
                                <CartItemThumbnail
                                  productId={item.productId}
                                  image={item.image}
                                  alt={item.name}
                                  sizeClass="h-11 w-11 rounded-[10px]"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-semibold text-[#553F30]">
                                    {item.name}
                                  </div>
                                  <div className="mt-0.5 text-[11px] text-[#7E624D] tabular-nums">
                                    {formatKRW(item.unitPrice)} × {item.quantity}개
                                  </div>
                                </div>
                                <div className="text-xs font-bold text-[#553F30] tabular-nums shrink-0">
                                  {formatKRW(item.unitPrice * item.quantity)}
                                </div>
                              </div>
                            ))}
                          </div>

                          {/* Price Summary */}
                          <div className="space-y-1.5 rounded-[14px] bg-[#F7E6A1]/30 p-3.5 text-xs border border-[#765B48]/10">
                            <div className="flex justify-between">
                              <span className="text-[#765B48]">상품 합계</span>
                              <span className="tabular-nums text-[#553F30]">
                                {formatKRW(activeOrder.subtotal)}
                              </span>
                            </div>
                            <div className="flex justify-between">
                              <span className="text-[#765B48]">배송비</span>
                              <span className="tabular-nums text-[#553F30]">
                                {activeOrder.shippingFee === 0
                                  ? '무료'
                                  : formatKRW(activeOrder.shippingFee)}
                              </span>
                            </div>
                            {typeof activeOrder.usedPoints === 'number' &&
                              activeOrder.usedPoints > 0 && (
                                <div className="flex justify-between text-[#B4536F]">
                                  <span>포인트 사용</span>
                                  <span className="tabular-nums font-semibold">
                                    -{activeOrder.usedPoints.toLocaleString('ko-KR')}P
                                  </span>
                                </div>
                              )}
                            <div className="flex justify-between border-t border-[#765B48]/12 pt-2 text-sm font-bold text-[#553F30]">
                              <span>총 결제 금액</span>
                              <span className="tabular-nums">{formatKRW(activeOrder.total)}</span>
                            </div>
                            {typeof activeOrder.earnedPoints === 'number' &&
                              activeOrder.earnedPoints > 0 && (
                                <div className="flex items-center justify-between pt-1 text-xs font-semibold text-[#2E6235]">
                                  <span className="inline-flex items-center gap-1">
                                    <Sparkles className="h-3.5 w-3.5" />
                                    회원 구매 1% 포인트 적립
                                  </span>
                                  <span className="tabular-nums">
                                    +{activeOrder.earnedPoints.toLocaleString('ko-KR')}P 적립 완료
                                  </span>
                                </div>
                              )}
                          </div>

                          {/* Recipient Info */}
                          <div className="space-y-1 border-t border-[#765B48]/12 pt-3 text-xs">
                            <div className="font-semibold text-[#553F30] mb-1">배송지 정보</div>
                            <div className="text-[#765B48]">
                              수령인: {activeOrder.customerName} ({activeOrder.customerPhone})
                            </div>
                            <div className="text-[#765B48] break-keep">
                              주소: {activeOrder.customerAddress}
                            </div>
                            {activeOrder.deliveryMemo && (
                              <div className="text-[#765B48] break-keep">
                                요청 사항: {activeOrder.deliveryMemo}
                              </div>
                            )}
                          </div>
                        </div>

                        <div className="flex flex-col sm:flex-row gap-2">
                          <button
                            type="button"
                            onClick={() => handleReorderItems(activeOrder)}
                            className="flex-1 min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-[16px] border border-[#765B48]/22 bg-[#F7E6A1]/65 px-4 py-2.5 text-sm font-semibold text-[#553F30] hover:bg-[#F7E6A1] transition-colors cursor-pointer"
                          >
                            <ShoppingBag className="h-4 w-4" />
                            <span>같은 상품 다시 담기</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setCartOpen(false)}
                            className="flex-1 min-h-[44px] rounded-[16px] bg-[#765B48] px-4 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                          >
                            쇼핑 계속하기
                          </button>
                        </div>
                      </div>
                    );
                  })()
                )
              ) : (
                <>
                  {/* Free Shipping Progress Gauge Bar */}
                  <div
                    className={`rounded-[18px] border p-4 transition-colors duration-300 ${
                      isFreeShippingUnlocked
                        ? 'border-[#765B48]/24 bg-[#F7E6A1]/40'
                        : 'border-[#765B48]/15 bg-white/85'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2 min-w-0">
                        {isFreeShippingUnlocked ? (
                          <CheckCircle2 className="h-4 w-4 shrink-0 text-[#2E6235]" />
                        ) : (
                          <Truck className="h-4 w-4 shrink-0 text-[#765B48]" />
                        )}
                        <span className="text-xs sm:text-[13px] font-semibold text-[#553F30] break-keep">
                          {subtotal === 0 ? (
                            <>30,000원 이상 구매 시 무료 배송</>
                          ) : isFreeShippingUnlocked ? (
                            <>무료 배송 달성! 배송비 3,000원이 절약되었어요</>
                          ) : (
                            <>
                              무료 배송까지{' '}
                              <strong className="text-[#B4536F] tabular-nums">
                                {formatKRW(freeShippingRemaining)}
                              </strong>{' '}
                              남았어요
                            </>
                          )}
                        </span>
                      </div>
                      <span
                        className={`shrink-0 text-xs font-bold tabular-nums ${
                          isFreeShippingUnlocked ? 'text-[#2E6235]' : 'text-[#765B48]'
                        }`}
                      >
                        {isFreeShippingUnlocked ? '달성' : `${freeShippingProgress}%`}
                      </span>
                    </div>

                    <div
                      role="progressbar"
                      aria-label="무료 배송 달성 진행률"
                      aria-valuemin={0}
                      aria-valuemax={100}
                      aria-valuenow={freeShippingProgress}
                      className="mt-2.5 h-2.5 w-full overflow-hidden rounded-full bg-[#765B48]/12"
                    >
                      <div
                        className={`h-full rounded-full transition-all duration-500 ease-out ${
                          isFreeShippingUnlocked
                            ? 'bg-[#765B48]'
                            : 'bg-gradient-to-r from-[#F6C6AD] via-[#E8BA6B] to-[#765B48]'
                        }`}
                        style={{ width: `${freeShippingProgress}%` }}
                      />
                    </div>

                    <div className="mt-2 flex items-center justify-between text-[11px] text-[#7E624D] tabular-nums">
                      <span>현재 담김 {formatKRW(subtotal)}</span>
                      <span>무료 배송 기준 {formatKRW(FREE_SHIPPING_THRESHOLD)}</span>
                    </div>
                  </div>

                  {cart.length === 0 ? (
                    <div className="py-6 text-center">
                      <CloudIllustration className="mx-auto w-24 h-16" />
                      <p className="mt-4 text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                        장바구니가 비어 있어요
                      </p>
                      <p className="mt-1 text-sm text-[#7E624D]">
                        아래 추천 제품을 바로 담아 보실 수 있습니다.
                      </p>
                      {user && orders.length > 0 && (
                        <button
                          type="button"
                          onClick={() => setDrawerTab('orders')}
                          className="mt-4 inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] border border-[#765B48]/20 bg-[#F7E6A1]/60 px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#F7E6A1] cursor-pointer"
                        >
                          <Truck className="h-4 w-4" />
                          최근 결제 내역 · 배송 현황 보기
                        </button>
                      )}
                      <div className="mt-6 space-y-2.5 text-left">
                        {PRODUCTS.map((p) => {
                          const isCustomSet = p.id === 'custom-diy-set';
                          return (
                            <div
                              key={p.id}
                              className="flex items-center justify-between gap-3 rounded-[16px] border border-[#765B48]/15 bg-white/75 p-3"
                            >
                              <div className="min-w-0">
                                <div className="truncate text-sm font-semibold text-[#553F30]">
                                  {p.name}
                                </div>
                                <div className="flex flex-wrap items-center gap-1.5 text-xs tabular-nums">
                                  {p.originalPrice && (
                                    <span className="text-[#7E624D] line-through">
                                      {formatKRW(p.originalPrice)}
                                    </span>
                                  )}
                                  <span className="font-semibold text-[#553F30]">
                                    {formatKRW(p.price)}
                                    {isCustomSet ? '~' : ''}
                                  </span>
                                  {p.discountRate && (
                                    <span className="font-semibold text-[#B4536F]">
                                      ({p.discountRate})
                                    </span>
                                  )}
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  if (isCustomSet) {
                                    setCartOpen(false);
                                    openProductDetail(p);
                                  } else {
                                    handleAddToCart(p, false);
                                  }
                                }}
                                className="min-h-[44px] min-w-[60px] shrink-0 whitespace-nowrap rounded-[14px] bg-[#F7E6A1] px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                              >
                                {isCustomSet ? '구성 고르기' : '담기'}
                              </button>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ) : (
                    <>
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-[#7E624D] tabular-nums">
                          담긴 상품 {cart.length}종 ({totalItems}개)
                        </span>
                        {confirmClearCart ? (
                          <div className="flex items-center gap-1.5">
                            <span className="text-xs text-[#7E624D]">비울까요?</span>
                            <button
                              type="button"
                              onClick={handleClearCart}
                              className="inline-text-btn rounded-[8px] bg-[#B4536F] px-2.5 py-1 text-xs font-semibold text-[#FFF9EB] hover:bg-[#963E58] transition-colors cursor-pointer"
                            >
                              비우기
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmClearCart(false)}
                              className="inline-text-btn rounded-[8px] border border-[#765B48]/20 bg-white px-2.5 py-1 text-xs font-medium text-[#553F30] hover:bg-[#F7E6A1]/50 transition-colors cursor-pointer"
                            >
                              취소
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmClearCart(true)}
                            className="inline-text-btn inline-flex items-center gap-1 rounded-[8px] px-2 py-1 text-xs font-medium text-[#7E624D] hover:bg-[#F3D1DC]/45 hover:text-[#B4536F] transition-colors cursor-pointer"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                            <span>전체 비우기</span>
                          </button>
                        )}
                      </div>

                      <div className="space-y-3">
                        {cart.map(({ product, quantity }) => (
                          <div
                            key={product.id}
                            className="flex items-center gap-3 rounded-[18px] border border-[#765B48]/15 bg-white/80 p-3.5"
                          >
                            <CartItemThumbnail
                              productId={product.id}
                              image={product.image}
                              alt={product.name}
                              sizeClass="h-16 w-16 rounded-[12px]"
                            />
                            <div className="min-w-0 flex-1">
                              <h4 className="truncate font-semibold text-sm text-[#553F30]">
                                {product.name}
                              </h4>
                              <p className="flex flex-wrap items-center gap-1.5 text-xs text-[#7E624D] tabular-nums">
                                {product.originalPrice && (
                                  <span className="line-through">
                                    {formatKRW(product.originalPrice)}
                                  </span>
                                )}
                                <span className="font-semibold text-[#553F30]">
                                  {formatKRW(product.price)}
                                </span>
                                {product.discountRate && (
                                  <span className="font-semibold text-[#B4536F]">
                                    {product.discountRate}
                                  </span>
                                )}
                              </p>
                              <div className="mt-2 inline-flex items-center gap-1 rounded-[12px] border border-[#765B48]/15 bg-[#FFF9EB] p-0.5">
                                <button
                                  type="button"
                                  aria-label={`${product.name} 수량 감소`}
                                  onClick={() => handleUpdateQty(product.id, -1)}
                                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-[#765B48] hover:bg-[#F7E6A1]/70 hover:text-[#553F30] cursor-pointer"
                                >
                                  <Minus className="h-4 w-4" />
                                </button>
                                <span className="min-w-[1.75rem] text-center text-sm font-semibold tabular-nums">
                                  {quantity}
                                </span>
                                <button
                                  type="button"
                                  aria-label={`${product.name} 수량 증가`}
                                  onClick={() => handleUpdateQty(product.id, 1)}
                                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-[#765B48] hover:bg-[#F7E6A1]/70 hover:text-[#553F30] cursor-pointer"
                                >
                                  <Plus className="h-4 w-4" />
                                </button>
                              </div>
                            </div>
                            <div className="flex flex-col items-end justify-between self-stretch shrink-0">
                              <button
                                type="button"
                                aria-label={`${product.name} 장바구니에서 삭제`}
                                onClick={() => handleRemoveFromCart(product.id)}
                                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] -mt-1 -mr-1 items-center justify-center rounded-[10px] text-[#7E624D] hover:bg-[#F3D1DC]/55 hover:text-[#B4536F] transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                              <div className="text-right text-sm font-bold text-[#553F30] tabular-nums">
                                {formatKRW(product.price * quantity)}
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>

                      {/* Low-Price Care Add-Ons for Free Shipping & Slime Care */}
                      <div className="rounded-[18px] border border-[#765B48]/14 bg-white/85 p-4">
                        <h3 className="text-xs font-semibold text-[#553F30]">
                          함께 담기 좋은 관리 소품
                        </h3>
                        <div className="mt-3 divide-y divide-[#765B48]/10">
                          {CARE_ADDON_PRODUCTS.map((addon) => (
                            <div
                              key={addon.id}
                              className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                            >
                              <CartItemThumbnail
                                productId={addon.id}
                                image={addon.image}
                                alt={addon.name}
                                sizeClass="h-10 w-10 rounded-[10px]"
                              />
                              <div className="min-w-0 flex-1">
                                <div className="truncate text-xs font-semibold text-[#553F30]">
                                  {addon.name}
                                </div>
                                <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#7E624D] tabular-nums">
                                  <span className="font-semibold text-[#553F30]">
                                    {formatKRW(addon.price)}
                                  </span>
                                  <span aria-hidden="true">·</span>
                                  <span className="truncate">{addon.textureLevel}</span>
                                </div>
                              </div>
                              <button
                                type="button"
                                onClick={() => handleAddToCart(addon, false)}
                                className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1 rounded-[11px] border border-[#765B48]/20 bg-[#F7E6A1]/65 px-3.5 py-2 text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                              >
                                <Plus className="h-3.5 w-3.5" />
                                <span>담기</span>
                              </button>
                            </div>
                          ))}
                        </div>
                      </div>

                      {/* Quick-Add Recommendations to Unlock Free Shipping */}
                      {freeShippingRemaining > 0 && freeShippingUpsellProducts.length > 0 && (
                        <div className="rounded-[18px] border border-[#765B48]/14 bg-[#F7E6A1]/25 p-4">
                          <h3 className="text-xs font-semibold text-[#553F30]">
                            가볍게 함께 담기 좋은 추천 상품
                          </h3>

                          <div className="mt-3 divide-y divide-[#765B48]/10">
                            {freeShippingUpsellProducts.map((rec) => (
                              <div
                                key={rec.id}
                                className="flex items-center gap-3 py-2.5 first:pt-0 last:pb-0"
                              >
                                <SafeImage
                                  src={rec.image}
                                  alt={rec.name}
                                  variant="thumb"
                                  fallbackTitle={rec.name}
                                  fallbackGradient={rec.fallbackGradient}
                                  className="h-11 w-11 shrink-0 rounded-[10px] object-cover border border-[#765B48]/12"
                                />
                                <div className="min-w-0 flex-1">
                                  <div className="truncate text-xs font-semibold text-[#553F30]">
                                    {rec.name}
                                  </div>
                                  <div className="mt-0.5 flex flex-wrap items-center gap-x-1.5 text-[11px] text-[#7E624D] tabular-nums">
                                    <span className="font-semibold text-[#553F30]">
                                      {formatKRW(rec.price)}
                                    </span>
                                    <span aria-hidden="true">·</span>
                                    <span>{rec.categoryLabel}</span>
                                  </div>
                                </div>
                                <button
                                  type="button"
                                  onClick={() => handleAddToCart(rec, false)}
                                  className="inline-flex min-h-[44px] shrink-0 whitespace-nowrap items-center gap-1 rounded-[12px] border border-[#765B48]/20 bg-[#FFF9EB] px-3.5 py-2 text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                                >
                                  <Plus className="h-3.5 w-3.5" />
                                  <span>담기</span>
                                </button>
                              </div>
                            ))}
                          </div>
                        </div>
                      )}

                  {/* Member vs Guest Checkout Mode Selector */}
                  <div className="border-t border-[#765B48]/15 pt-5 space-y-4">
                    {user ? (
                      <div className="rounded-[16px] border border-[#765B48]/15 bg-[#F7E6A1]/35 px-4 py-3 text-xs space-y-2.5">
                        <div className="flex items-center justify-between gap-3">
                          <div className="flex items-center gap-2.5 min-w-0">
                            {user.photoURL ? (
                              <SafeImage
                                src={user.photoURL}
                                alt={userProfile?.displayName || user.displayName || '회원'}
                                variant="avatar"
                                className="h-7 w-7 shrink-0 rounded-full object-cover border border-[#765B48]/20"
                              />
                            ) : (
                              <UserIcon className="h-5 w-5 shrink-0 text-[#765B48]" />
                            )}
                            <div className="min-w-0">
                              <div className="truncate font-semibold text-[#553F30]">
                                {userProfile?.displayName || user.displayName || '회원'}님 회원 구매
                              </div>
                              <div className="text-[11px] text-[#7E624D]">
                                보유 포인트{' '}
                                <strong className="text-[#553F30] tabular-nums">
                                  {(userProfile?.points ?? 0).toLocaleString('ko-KR')}P
                                </strong>{' '}
                                · 구매 완료 시 1% 적립
                              </div>
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() => setAuthModalOpen(true)}
                            className="shrink-0 text-[11px] font-semibold text-[#765B48] underline underline-offset-2 hover:text-[#553F30] cursor-pointer"
                          >
                            내 정보
                          </button>
                        </div>

                        {userProfile && !userProfile.registrationCompleted && (
                          <button
                            type="button"
                            onClick={openOnboardingModal}
                            className="flex w-full items-center justify-between gap-2 rounded-[12px] border border-[#765B48]/18 bg-white/90 px-3 py-2 text-[11px] font-semibold text-[#553F30] hover:bg-[#F7E6A1]/60 transition-colors cursor-pointer"
                          >
                            <span className="inline-flex items-center gap-1.5">
                              <Gift className="h-3.5 w-3.5 text-[#B4536F]" />
                              약관 동의하고 신규 가입 환영 +{WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 받기
                            </span>
                            <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#765B48]" />
                          </button>
                        )}
                      </div>
                    ) : (
                      <div className="space-y-3">
                        <div
                          role="tablist"
                          aria-label="주문 유형 선택"
                          className="grid grid-cols-2 gap-2 rounded-[16px] border border-[#765B48]/15 bg-white/80 p-1.5"
                        >
                          <button
                            type="button"
                            role="tab"
                            aria-selected={checkoutMode === 'member'}
                            onClick={() => {
                              setCheckoutMode('member');
                              setOrderError(null);
                            }}
                            className={`flex flex-col items-center justify-center rounded-[12px] px-3 py-2.5 transition-colors cursor-pointer ${
                              checkoutMode === 'member'
                                ? 'bg-[#765B48] text-[#FFF9EB] shadow-sm'
                                : 'text-[#553F30] hover:bg-[#F7E6A1]/35'
                            }`}
                          >
                            <span className="text-xs font-bold">회원 구매</span>
                            <span
                              className={`mt-0.5 text-[10px] font-semibold ${
                                checkoutMode === 'member' ? 'text-[#F7E6A1]' : 'text-[#B4536F]'
                              }`}
                            >
                              1% 적립 · 첫 가입 1,000P
                            </span>
                          </button>

                          <button
                            type="button"
                            role="tab"
                            aria-selected={checkoutMode === 'guest'}
                            onClick={() => {
                              setCheckoutMode('guest');
                              setOrderError(null);
                            }}
                            className={`flex flex-col items-center justify-center rounded-[12px] px-3 py-2.5 transition-colors cursor-pointer ${
                              checkoutMode === 'guest'
                                ? 'bg-[#765B48] text-[#FFF9EB] shadow-sm'
                                : 'text-[#553F30] hover:bg-[#F7E6A1]/35'
                            }`}
                          >
                            <span className="text-xs font-bold">비회원 구매</span>
                            <span
                              className={`mt-0.5 text-[10px] font-medium ${
                                checkoutMode === 'guest' ? 'text-[#FFF9EB]/85' : 'text-[#7E624D]'
                              }`}
                            >
                              로그인 없이 바로
                            </span>
                          </button>
                        </div>

                        {checkoutMode === 'member' && (
                          <div className="rounded-[20px] border border-[#765B48]/18 bg-[#F7E6A1]/30 p-5 space-y-4">
                            <div>
                              <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                                로그인 / 회원가입 후 주문서 작성
                              </h3>
                              <p className="mt-1 text-xs leading-[1.6] text-[#765B48] break-keep">
                                Google 계정으로 1초 로그인·회원가입하면 바로 주문서를 작성할 수 있고, 첫 가입 환영 1,000P와 구매 금액 1% 적립 혜택을 받을 수 있어요.
                              </p>
                            </div>

                            <div className="space-y-1.5 rounded-[14px] border border-[#765B48]/14 bg-white/85 px-3.5 py-2.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#553F30]">
                                  <Gift className="h-4 w-4 text-[#B4536F]" />
                                  첫 가입 시 환영 포인트
                                </span>
                                <span className="font-bold text-[#B4536F] tabular-nums">
                                  +{WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 즉시 지급
                                </span>
                              </div>
                              <div className="flex items-center justify-between border-t border-[#765B48]/10 pt-1.5">
                                <span className="inline-flex items-center gap-1.5 font-semibold text-[#553F30]">
                                  <Sparkles className="h-4 w-4 text-[#2E6235]" />
                                  이번 주문 1% 적립 예정
                                </span>
                                <span className="font-bold text-[#2E6235] tabular-nums">
                                  +{expectedMemberPoints.toLocaleString('ko-KR')}P
                                </span>
                              </div>
                            </div>

                            <div className="space-y-1.5 text-[11px] text-[#765B48]">
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#553F30]" />
                                <span>첫 가입 시 약관 동의만으로 환영 포인트 1,000P 즉시 지급</span>
                              </div>
                              <div className="flex items-center gap-2">
                                <CheckCircle2 className="h-3.5 w-3.5 shrink-0 text-[#553F30]" />
                                <span>배송지 자동 입력 · 결제 내역 및 찜 목록 영구 저장</span>
                              </div>
                            </div>

                            {authError && (
                              <p role="alert" className="text-xs font-medium text-[#B91C1C] break-keep">
                                {authError}
                              </p>
                            )}

                            <button
                              type="button"
                              onClick={handleGoogleSignIn}
                              disabled={authLoading}
                              className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-[16px] bg-[#765B48] px-4 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                            >
                              <LogIn className="h-4 w-4" />
                              <span>
                                {authLoading ? '로그인 연결 중...' : 'Google로 로그인 / 회원가입하기'}
                              </span>
                            </button>
                          </div>
                        )}
                      </div>
                    )}

                    {/* Quick Order Form (Shown when logged in OR guest mode is selected) */}
                    {(user || checkoutMode === 'guest') && (
                      <form onSubmit={handlePlaceOrder} className="space-y-3">
                        <h3 className="text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                          {user ? '회원 주문서 작성' : '비회원 주문서 작성'}
                        </h3>
                        <div>
                          <label htmlFor="order-name" className="block text-xs font-medium text-[#765B48] mb-1">
                            받으시는 분
                          </label>
                          <input
                            id="order-name"
                            type="text"
                            value={customerName}
                            onChange={(e) => setCustomerName(e.target.value)}
                            placeholder="받으시는 분 성함"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="order-phone" className="block text-xs font-medium text-[#765B48] mb-1">
                            연락처
                          </label>
                          <input
                            id="order-phone"
                            type="tel"
                            maxLength={13}
                            value={customerPhone}
                            onChange={(e) =>
                              setCustomerPhone(formatKoreanPhoneInput(e.target.value))
                            }
                            placeholder="010-0000-0000"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="order-address" className="block text-xs font-medium text-[#765B48] mb-1">
                            배송 주소
                          </label>
                          <input
                            id="order-address"
                            type="text"
                            value={customerAddress}
                            onChange={(e) => setCustomerAddress(e.target.value)}
                            placeholder="도로명 주소 및 상세 주소"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                          />
                        </div>
                        <div>
                          <label htmlFor="order-memo" className="block text-xs font-medium text-[#765B48] mb-1">
                            배송 요청 사항 (선택)
                          </label>
                          <input
                            id="order-memo"
                            type="text"
                            maxLength={120}
                            value={deliveryMemo}
                            onChange={(e) => setDeliveryMemo(e.target.value)}
                            placeholder="예: 문 앞에 놓아 주세요 / 선물용 메모 등"
                            className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                          />
                        </div>

                        {user && (
                          <div className="rounded-[14px] border border-[#765B48]/18 bg-white/85 p-3.5">
                            <div className="flex items-center justify-between gap-2">
                              <label
                                htmlFor="order-points"
                                className="text-xs font-semibold text-[#553F30]"
                              >
                                적립 포인트 사용
                              </label>
                              <span className="text-xs text-[#765B48] tabular-nums">
                                보유{' '}
                                <strong className="text-[#553F30]">
                                  {availableMemberPoints.toLocaleString('ko-KR')}P
                                </strong>
                              </span>
                            </div>
                            {availableMemberPoints > 0 ? (
                              <div className="mt-2 flex items-center gap-2">
                                <input
                                  id="order-points"
                                  type="text"
                                  inputMode="numeric"
                                  value={appliedPoints === 0 ? '' : String(appliedPoints)}
                                  onChange={(e) => {
                                    const digits = e.target.value.replace(/\D/g, '');
                                    const parsed = digits ? Number(digits) : 0;
                                    setPointsToUse(Math.min(maxUsablePoints, Math.max(0, parsed)));
                                  }}
                                  placeholder={`최대 ${maxUsablePoints.toLocaleString('ko-KR')}P`}
                                  className="min-w-0 flex-1 rounded-[12px] border border-[#765B48]/20 bg-[#FFF9EB]/50 px-3 py-2 text-sm text-[#553F30] tabular-nums placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                                />
                                <button
                                  type="button"
                                  onClick={() =>
                                    setPointsToUse(
                                      appliedPoints >= maxUsablePoints ? 0 : maxUsablePoints
                                    )
                                  }
                                  className="min-h-[40px] shrink-0 rounded-[12px] border border-[#765B48]/22 bg-[#F7E6A1]/65 px-3 py-1.5 text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                                >
                                  {appliedPoints >= maxUsablePoints ? '사용 취소' : '전액 사용'}
                                </button>
                              </div>
                            ) : (
                              <p className="mt-1 text-[11px] text-[#7E624D] break-keep">
                                사용 가능한 포인트가 없습니다. 구매 완료 시 1%가 자동 적립돼요.
                              </p>
                            )}
                          </div>
                        )}

                        {!user && (
                          <div className="rounded-[14px] border border-[#765B48]/18 bg-[#F7E6A1]/28 p-3.5">
                            <label
                              htmlFor="order-guest-pin"
                              className="block text-xs font-semibold text-[#553F30] mb-1"
                            >
                              비회원 주문 조회용 비밀번호 (숫자 4자리)
                            </label>
                            <input
                              id="order-guest-pin"
                              type="text"
                              inputMode="numeric"
                              maxLength={4}
                              autoComplete="off"
                              value={guestOrderPin}
                              onChange={(e) =>
                                setGuestOrderPin(e.target.value.replace(/\D/g, '').slice(0, 4))
                              }
                              placeholder="예: 1234"
                              className="w-full rounded-[12px] border border-[#765B48]/22 bg-white px-3.5 py-2 text-sm font-bold tracking-[0.3em] text-[#553F30] placeholder:font-normal placeholder:tracking-normal placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none tabular-nums"
                            />
                            <p className="mt-1.5 text-[11px] leading-[1.5] text-[#765B48] break-keep">
                              나만 아는 숫자 4자리를 적어 주세요. 나중에 [결제 · 배송] 탭에서 연락처와 숫자 4자리로 결제 내역과 배송 현황을 조회할 수 있어요.
                            </p>
                          </div>
                        )}

                        <div>
                          <span className="block text-xs font-medium text-[#765B48] mb-1.5">
                            결제 수단
                          </span>
                          <div className="grid grid-cols-2 gap-2">
                            {PAYMENT_METHODS.map((method) => {
                              const selected = paymentMethod === method;
                              return (
                                <button
                                  key={method}
                                  type="button"
                                  onClick={() => setPaymentMethod(method)}
                                  className={`min-h-[44px] rounded-[12px] border px-3 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                                    selected
                                      ? 'border-[#765B48] bg-[#765B48] text-[#FFF9EB]'
                                      : 'border-[#765B48]/18 bg-white text-[#765B48] hover:bg-[#F7E6A1]/40'
                                  }`}
                                >
                                  {method}
                                </button>
                              );
                            })}
                          </div>
                        </div>

                        {orderError && (
                          <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                            {orderError}
                          </p>
                        )}

                        <div className="space-y-1.5 rounded-[16px] bg-[#F7E6A1]/35 p-4 text-sm">
                          <div className="flex justify-between">
                            <span>상품 금액</span>
                            <span className="tabular-nums">{formatKRW(subtotal)}</span>
                          </div>
                          <div className="flex justify-between">
                            <span>배송비</span>
                            <span className="tabular-nums">
                              {shippingFee === 0 ? '무료' : formatKRW(shippingFee)}
                            </span>
                          </div>
                          {appliedPoints > 0 && (
                            <div className="flex justify-between text-[#B4536F]">
                              <span>포인트 할인</span>
                              <span className="tabular-nums font-semibold">
                                -{appliedPoints.toLocaleString('ko-KR')}P
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between text-xs text-[#765B48]">
                            <span>예상 배송 기간</span>
                            <span>평균 2~3일 소요 (영업일 기준)</span>
                          </div>
                          {user ? (
                            <div className="flex justify-between text-xs font-semibold text-[#2E6235]">
                              <span>구매 완료 적립 포인트 (1%)</span>
                              <span className="tabular-nums">
                                +{expectedMemberPoints.toLocaleString('ko-KR')}P
                              </span>
                            </div>
                          ) : (
                            <div className="flex items-center justify-between gap-2 text-xs text-[#7E624D]">
                              <span>포인트 적립</span>
                              <span className="text-right">
                                미적립{' '}
                                <button
                                  type="button"
                                  onClick={() => setCheckoutMode('member')}
                                  className="inline-text-btn font-semibold text-[#B4536F] underline underline-offset-2 hover:text-[#553F30] cursor-pointer"
                                >
                                  (회원 시 +{expectedMemberPoints.toLocaleString('ko-KR')}P)
                                </button>
                              </span>
                            </div>
                          )}
                          <div className="flex justify-between border-t border-[#765B48]/15 pt-2 text-base font-bold text-[#553F30]">
                            <span>총 결제 금액</span>
                            <span className="tabular-nums">{formatKRW(grandTotal)}</span>
                          </div>
                        </div>

                        <button
                          type="submit"
                          disabled={orderSubmitting}
                          className="w-full min-h-[48px] rounded-[18px] bg-[#F7E6A1] border border-[#765B48]/25 py-3 text-base font-bold tracking-[-0.015em] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors duration-200 cursor-pointer disabled:opacity-60"
                        >
                          {orderSubmitting
                            ? '결제 처리 중...'
                            : user
                              ? '결제 및 주문하기'
                              : '비회원 결제 및 주문하기'}
                        </button>
                        <p className="text-center text-xs text-[#7E624D] break-keep">
                          ※ 시연용 가상 결제이며 실제 요금이 청구되지 않습니다.
                        </p>
                      </form>
                    )}
                  </div>
                    </>
                  )}
                </>
              )}
            </div>
          </aside>
        </div>
      )}

      {/* Shopper Login & Member Account Modal */}
      {authModalOpen && (
        <div
          className="fixed inset-0 z-[75] flex items-center justify-center bg-[#553F30]/40 px-4 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
          aria-label={user ? '내 회원 정보' : '로그인 / 회원가입'}
        >
          <div
            className="fixed inset-0"
            onClick={() => setAuthModalOpen(false)}
            aria-hidden="true"
          />
          <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[26px] border border-[#765B48]/20 bg-[#FFF9EB] p-5 sm:p-7 text-[#765B48] shadow-2xl">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#7E624D]">회원 정보</div>
                <h2 className="mt-0.5 font-display text-2xl text-[#553F30]">
                  {user ? '내 계정 및 배송지 관리' : '로그인 / 회원가입'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="로그인 창 닫기"
                onClick={() => setAuthModalOpen(false)}
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[#765B48]/20 hover:bg-[#F7E6A1] cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {!user ? (
              <div className="mt-5 space-y-5">
                <p className="text-sm leading-[1.65] text-[#765B48] break-keep">
                  Google 계정으로 1초 간편 로그인 · 회원가입을 시작해 보세요. 처음 가입하시면 약관 동의 후 환영 포인트 1,000P를 바로 드려요.
                </p>

                <div className="space-y-2.5 rounded-[18px] border border-[#765B48]/15 bg-[#F7E6A1]/30 p-4 text-xs">
                  <div className="flex items-start gap-2.5">
                    <Gift className="h-4 w-4 shrink-0 text-[#B4536F] mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#553F30]">
                        신규 회원가입 축하 +{WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 즉시 지급
                      </div>
                      <div className="text-[#765B48]">첫 로그인 후 간단한 약관 동의만으로 바로 적립됩니다.</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <Sparkles className="h-4 w-4 shrink-0 text-[#2E6235] mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#553F30]">구매 완료 시 1% 포인트 자동 적립</div>
                      <div className="text-[#765B48]">회원으로 주문하면 상품 금액의 1%가 계정에 차곡차곡 쌓여요.</div>
                    </div>
                  </div>
                  <div className="flex items-start gap-2.5">
                    <CheckCircle2 className="h-4 w-4 shrink-0 text-[#553F30] mt-0.5" />
                    <div>
                      <div className="font-semibold text-[#553F30]">배송지 저장 · 주문 내역 · 찜 영구 보관</div>
                      <div className="text-[#765B48]">다른 기기에서 접속해도 내 정보와 주문을 바로 불러올 수 있어요.</div>
                    </div>
                  </div>
                </div>

                {authError && (
                  <p role="alert" className="text-xs font-medium text-[#B91C1C] break-keep">
                    {authError}
                  </p>
                )}

                <button
                  type="button"
                  onClick={handleGoogleSignIn}
                  disabled={authLoading}
                  className="flex w-full min-h-[48px] items-center justify-center gap-2.5 rounded-[18px] bg-[#765B48] px-5 py-3 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                >
                  <LogIn className="h-4 w-4" />
                  <span>{authLoading ? '로그인 연결 중...' : 'Google로 로그인 / 회원가입'}</span>
                </button>
              </div>
            ) : (
              <div className="mt-5 space-y-5">
                <div className="flex items-center justify-between gap-3 rounded-[18px] border border-[#765B48]/15 bg-white/85 p-3.5">
                  <div className="flex items-center gap-3 min-w-0">
                    {user.photoURL ? (
                      <SafeImage
                        src={user.photoURL}
                        alt={userProfile?.displayName || user.displayName || '회원'}
                        variant="avatar"
                        className="h-11 w-11 shrink-0 rounded-full object-cover border border-[#765B48]/20"
                      />
                    ) : (
                      <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-full bg-[#F7E6A1] text-[#553F30]">
                        <UserIcon className="h-5 w-5" />
                      </div>
                    )}
                    <div className="min-w-0">
                      <div className="truncate font-semibold text-sm text-[#553F30]">
                        {userProfile?.displayName || user.displayName || '말랑상점 회원'}
                      </div>
                      <div className="truncate text-xs text-[#7E624D]">{user.email}</div>
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={handleSignOut}
                    disabled={authLoading}
                    className="inline-flex min-h-[44px] shrink-0 items-center gap-1 rounded-[12px] border border-[#765B48]/20 px-3 py-1.5 text-xs font-medium text-[#765B48] hover:bg-[#F3D1DC]/40 cursor-pointer"
                  >
                    <LogOut className="h-3.5 w-3.5" />
                    <span>로그아웃</span>
                  </button>
                </div>

                <div className="rounded-[16px] border border-[#765B48]/15 bg-[#F7E6A1]/35 px-4 py-3 space-y-2.5">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-[11px] font-semibold text-[#765B48]">보유 적립 포인트</div>
                      <div className="mt-0.5 text-[11px] text-[#7E624D]">
                        회원 구매 완료 시 상품 금액의 1% 자동 적립
                      </div>
                    </div>
                    <div className="text-xl font-bold tracking-[-0.015em] text-[#553F30] tabular-nums">
                      {(userProfile?.points ?? 0).toLocaleString('ko-KR')}P
                    </div>
                  </div>

                  {userProfile && !userProfile.registrationCompleted && (
                    <button
                      type="button"
                      onClick={openOnboardingModal}
                      className="flex w-full min-h-[44px] items-center justify-between gap-2 rounded-[12px] border border-[#765B48]/18 bg-white/90 px-3 py-2 text-xs font-semibold text-[#553F30] hover:bg-[#FFF9EB] transition-colors cursor-pointer"
                    >
                      <span className="inline-flex items-center gap-1.5">
                        <Gift className="h-4 w-4 text-[#B4536F]" />
                        회원가입 마무리하고 +{WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 받기
                      </span>
                      <ChevronRight className="h-4 w-4 shrink-0 text-[#765B48]" />
                    </button>
                  )}
                </div>

                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setAuthModalOpen(false);
                      setDrawerTab('orders');
                      setCartOpen(true);
                    }}
                    className="flex w-full min-h-[46px] items-center justify-between gap-2 rounded-[16px] border border-[#765B48]/18 bg-white px-4 py-2.5 text-sm font-semibold text-[#553F30] hover:bg-[#F7E6A1]/45 transition-colors cursor-pointer"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Package className="h-4 w-4 text-[#765B48]" />
                      <span>내 주문 · 배송 조회</span>
                    </span>
                    <span className="inline-flex items-center gap-1 text-xs font-bold text-[#765B48] tabular-nums">
                      <span>{orders.length}건</span>
                      <ChevronRight className="h-4 w-4" />
                    </span>
                  </button>
                </div>

                {!personalInfoUnlocked ? (
                  <div className="rounded-[20px] border border-[#765B48]/18 bg-white/90 p-4 sm:p-5 space-y-3.5">
                    <div className="flex items-start gap-3">
                      <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-[14px] bg-[#F3D1DC]/55 text-[#553F30]">
                        <Lock className="h-4 w-4" />
                      </div>
                      <div className="min-w-0">
                        <h3 className="text-sm font-bold text-[#553F30]">
                          개인정보 · 배송지 관리 (잠금됨)
                        </h3>
                        <p className="mt-1 text-xs leading-[1.6] text-[#765B48] break-keep">
                          이름, 연락처, 배송 주소는 개인정보 보호를 위해 숨겨져 있습니다. 로그인한 Google 계정으로 한 번 더 본인 확인을 거치면 열람하고 수정할 수 있어요.
                        </p>
                      </div>
                    </div>

                    {reauthError && (
                      <p role="alert" className="text-xs font-medium text-[#B91C1C] break-keep">
                        {reauthError}
                      </p>
                    )}

                    <button
                      type="button"
                      onClick={handleReauthForPersonalInfo}
                      disabled={reauthLoading}
                      className="flex w-full min-h-[46px] items-center justify-center gap-2 rounded-[15px] bg-[#765B48] px-4 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                    >
                      <ShieldCheck className="h-4 w-4 shrink-0" />
                      <span>
                        {reauthLoading
                          ? 'Google 본인 확인 중...'
                          : 'Google 계정으로 본인 확인 후 열기'}
                      </span>
                    </button>
                  </div>
                ) : (
                  <div className="space-y-3.5 rounded-[20px] border border-[#2E6248]/25 bg-white/90 p-4 sm:p-5">
                    <div className="flex flex-wrap items-center justify-between gap-2 border-b border-[#765B48]/12 pb-3">
                      <div className="flex items-center gap-1.5 text-xs font-bold text-[#2E6248]">
                        <ShieldCheck className="h-4 w-4 shrink-0" />
                        <span>본인 확인 완료</span>
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          setPersonalInfoUnlocked(false);
                          setReauthError(null);
                          setAuthError(null);
                        }}
                        className="inline-text-btn inline-flex items-center gap-1 text-[11px] font-semibold text-[#7E624D] hover:text-[#553F30] underline underline-offset-2 cursor-pointer"
                      >
                        <Lock className="h-3 w-3" />
                        <span>다시 잠그기</span>
                      </button>
                    </div>

                    <form onSubmit={handleSaveProfile} className="space-y-3">
                      <div>
                        <label htmlFor="profile-name" className="block text-xs font-medium text-[#765B48] mb-1">
                          기본 수령인 (이름)
                        </label>
                        <input
                          id="profile-name"
                          type="text"
                          maxLength={60}
                          value={profileName}
                          onChange={(e) => setProfileName(e.target.value)}
                          placeholder="이름"
                          className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] focus:border-[#765B48] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-phone" className="block text-xs font-medium text-[#765B48] mb-1">
                          기본 연락처
                        </label>
                        <input
                          id="profile-phone"
                          type="tel"
                          maxLength={13}
                          value={profilePhone}
                          onChange={(e) =>
                            setProfilePhone(formatKoreanPhoneInput(e.target.value))
                          }
                          placeholder="010-0000-0000"
                          className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] focus:border-[#765B48] focus:outline-none"
                        />
                      </div>
                      <div>
                        <label htmlFor="profile-address" className="block text-xs font-medium text-[#765B48] mb-1">
                          기본 배송 주소
                        </label>
                        <input
                          id="profile-address"
                          type="text"
                          maxLength={200}
                          value={profileAddress}
                          onChange={(e) => setProfileAddress(e.target.value)}
                          placeholder="도로명 주소 및 상세 주소"
                          className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] focus:border-[#765B48] focus:outline-none"
                        />
                      </div>

                      {authError && (
                        <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                          {authError}
                        </p>
                      )}

                      <button
                        type="submit"
                        disabled={profileSaving}
                        className="w-full min-h-[44px] rounded-[14px] bg-[#F7E6A1] border border-[#765B48]/25 text-sm font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer disabled:opacity-60"
                      >
                        {profileSaving ? '저장 중...' : '개인정보 · 배송지 저장'}
                      </button>
                      <p className="text-center text-[11px] text-[#7E624D] break-keep">
                        회원 정보 창을 닫으면 개인정보 보호를 위해 자동으로 다시 잠깁니다.
                      </p>
                    </form>
                  </div>
                )}
              </div>
            )}
          </div>
        </div>
      )}

      {/* First-Time Member Signup Onboarding & 1,000P Welcome Bonus Modal */}
      {onboardingModalOpen && user && (
        <div
          className="fixed inset-0 z-[80] flex items-center justify-center bg-[#553F30]/45 px-4 py-6 backdrop-blur-[3px]"
          role="dialog"
          aria-modal="true"
          aria-label="간편 회원가입 마무리 및 환영 포인트 지급"
        >
          <div
            className="fixed inset-0"
            onClick={() => {
              if (!onboardingSaving) {
                try {
                  window.localStorage.setItem(`mallang_onboarding_dismissed_v1:${user.uid}`, '1');
                } catch {
                  // Ignore storage errors in private mode
                }
                setOnboardingModalOpen(false);
              }
            }}
            aria-hidden="true"
          />
          <div className="relative z-10 max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] p-5 sm:p-7 text-[#765B48] shadow-2xl">
            {onboardingCelebrationPoints !== null ? (
              <div className="py-3 text-center space-y-5">
                <div className="mx-auto flex h-16 w-16 items-center justify-center rounded-[22px] border border-[#765B48]/18 bg-[#F7E6A1] text-[#553F30]">
                  <Gift className="h-8 w-8 text-[#B4536F]" />
                </div>
                <div>
                  <div className="text-xs font-semibold text-[#B4536F]">
                    가입 혜택
                  </div>
                  <h2 className="mt-1 font-display text-2xl text-[#553F30]">
                    회원가입을 축하드려요!
                  </h2>
                  <p className="mt-2 text-sm leading-[1.6] text-[#765B48] break-keep">
                    {userProfile?.displayName || user.displayName || '말랑상점 회원'}님의 가입이 완료되어
                    {onboardingCelebrationPoints > 0
                      ? ` 신규 가입 환영 포인트 +${onboardingCelebrationPoints.toLocaleString('ko-KR')}P가 계정에 지급되었습니다.`
                      : ' 모든 회원 혜택을 바로 이용하실 수 있습니다.'}
                  </p>
                </div>

                <div className="rounded-[18px] border border-[#765B48]/16 bg-white/90 px-4 py-3.5 space-y-1.5 text-xs">
                  <div className="flex items-center justify-between">
                    <span className="text-[#7E624D]">현재 보유 포인트</span>
                    <span className="text-lg font-bold tracking-[-0.015em] text-[#553F30] tabular-nums">
                      {(userProfile?.points ?? 0).toLocaleString('ko-KR')}P
                    </span>
                  </div>
                  <div className="flex items-center justify-between text-[11px] text-[#2E6235] font-semibold">
                    <span>추가 회원 혜택</span>
                    <span>구매 완료 시마다 1% 자동 적립</span>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setOnboardingModalOpen(false);
                    setOnboardingCelebrationPoints(null);
                  }}
                  className="w-full min-h-[48px] rounded-[18px] bg-[#765B48] py-3 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                >
                  {cartOpen && cart.length > 0 ? '주문서 이어서 작성하기' : '쇼핑 시작하기'}
                </button>
              </div>
            ) : (
              <>
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-[#B4536F]">
                      말랑상점 회원가입
                    </div>
                    <h2 className="mt-0.5 font-display text-2xl text-[#553F30]">
                      간편 회원가입 마무리
                    </h2>
                  </div>
                  <button
                    type="button"
                    aria-label="회원가입 창 닫기"
                    onClick={() => {
                      try {
                        window.localStorage.setItem(`mallang_onboarding_dismissed_v1:${user.uid}`, '1');
                      } catch {
                        // Ignore storage errors in private mode
                      }
                      setOnboardingModalOpen(false);
                    }}
                    className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[#765B48]/20 hover:bg-[#F7E6A1] cursor-pointer"
                  >
                    <X className="h-5 w-5" />
                  </button>
                </div>

                {/* 1,000P Welcome Bonus Callout */}
                <div className="mt-4 flex items-center justify-between gap-3 rounded-[18px] border border-[#765B48]/18 bg-gradient-to-r from-[#F7E6A1]/65 to-[#F3D1DC]/45 px-4 py-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-[12px] bg-[#FFF9EB] text-[#B4536F] border border-[#765B48]/15">
                      <Gift className="h-4 w-4" />
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-bold text-[#553F30]">
                        가입 완료 즉시 +{WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 지급
                      </div>
                      <div className="text-[11px] text-[#765B48] break-keep">
                        약관 동의 후 바로 적립 + 구매 시 1% 추가 적립
                      </div>
                    </div>
                  </div>
                </div>

                <form onSubmit={handleCompleteOnboarding} className="mt-4 space-y-3.5">
                  <div>
                    <label
                      htmlFor="onboarding-name"
                      className="block text-xs font-semibold text-[#553F30] mb-1"
                    >
                      이름 / 닉네임 <span className="text-[#B4536F]">*</span>
                    </label>
                    <input
                      id="onboarding-name"
                      type="text"
                      maxLength={60}
                      value={onboardingName}
                      onChange={(e) => setOnboardingName(e.target.value)}
                      placeholder="예: 민지"
                      className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label
                        htmlFor="onboarding-phone"
                        className="block text-xs font-medium text-[#765B48] mb-1"
                      >
                        연락처 (선택)
                      </label>
                      <input
                        id="onboarding-phone"
                        type="tel"
                        maxLength={13}
                        value={onboardingPhone}
                        onChange={(e) =>
                          setOnboardingPhone(formatKoreanPhoneInput(e.target.value))
                        }
                        placeholder="010-0000-0000"
                        className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="onboarding-address"
                        className="block text-xs font-medium text-[#765B48] mb-1"
                      >
                        기본 배송지 (선택)
                      </label>
                      <input
                        id="onboarding-address"
                        type="text"
                        maxLength={200}
                        value={onboardingAddress}
                        onChange={(e) => setOnboardingAddress(e.target.value)}
                        placeholder="주문 시 자동 입력"
                        className="w-full rounded-[14px] border border-[#765B48]/20 bg-white px-3.5 py-2 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Terms & Privacy Consent Box */}
                  <div className="rounded-[18px] border border-[#765B48]/16 bg-white/85 p-4 space-y-2.5">
                    <label className="flex items-center gap-2.5 pb-2 border-b border-[#765B48]/12 cursor-pointer select-none">
                      <input
                        type="checkbox"
                        checked={
                          onboardingTermsAgreed &&
                          onboardingPrivacyAgreed &&
                          onboardingMarketingAgreed
                        }
                        onChange={(e) => {
                          const next = e.target.checked;
                          setOnboardingTermsAgreed(next);
                          setOnboardingPrivacyAgreed(next);
                          setOnboardingMarketingAgreed(next);
                          if (next) setOnboardingError(null);
                        }}
                        className="h-4 w-4 rounded accent-[#765B48] cursor-pointer"
                      />
                      <span className="text-xs font-bold text-[#553F30]">
                        약관 전체 동의하기
                      </span>
                    </label>

                    <div className="space-y-2 text-xs">
                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={onboardingTermsAgreed}
                            onChange={(e) => {
                              setOnboardingTermsAgreed(e.target.checked);
                              if (e.target.checked) setOnboardingError(null);
                            }}
                            className="h-4 w-4 rounded accent-[#765B48] cursor-pointer"
                          />
                          <span className="text-[#553F30]">
                            <strong className="text-[#B4536F]">[필수]</strong> 서비스 이용약관 동의
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setOnboardingExpandedDoc((prev) => (prev === 'terms' ? null : 'terms'))
                          }
                          className="inline-text-btn shrink-0 px-1 py-1 text-[11px] font-medium text-[#7E624D] underline underline-offset-2 hover:text-[#553F30] cursor-pointer"
                        >
                          {onboardingExpandedDoc === 'terms' ? '접기' : '보기'}
                        </button>
                      </div>
                      {onboardingExpandedDoc === 'terms' && (
                        <div className="rounded-[12px] bg-[#FFF9EB] border border-[#765B48]/12 p-3 text-[11px] leading-[1.55] text-[#765B48] break-keep">
                          말랑상점 온라인 스토어의 상품 주문, 배송, 포인트 적립 및 회원 서비스 이용 기준에 동의합니다. 적립된 포인트는 회원 계정에 안전하게 보관됩니다.
                        </div>
                      )}

                      <div className="flex items-center justify-between gap-2">
                        <label className="flex items-center gap-2.5 cursor-pointer select-none">
                          <input
                            type="checkbox"
                            checked={onboardingPrivacyAgreed}
                            onChange={(e) => {
                              setOnboardingPrivacyAgreed(e.target.checked);
                              if (e.target.checked) setOnboardingError(null);
                            }}
                            className="h-4 w-4 rounded accent-[#765B48] cursor-pointer"
                          />
                          <span className="text-[#553F30]">
                            <strong className="text-[#B4536F]">[필수]</strong> 개인정보 수집 및 이용 동의
                          </span>
                        </label>
                        <button
                          type="button"
                          onClick={() =>
                            setOnboardingExpandedDoc((prev) =>
                              prev === 'privacy' ? null : 'privacy'
                            )
                          }
                          className="inline-text-btn shrink-0 px-1 py-1 text-[11px] font-medium text-[#7E624D] underline underline-offset-2 hover:text-[#553F30] cursor-pointer"
                        >
                          {onboardingExpandedDoc === 'privacy' ? '접기' : '보기'}
                        </button>
                      </div>
                      {onboardingExpandedDoc === 'privacy' && (
                        <div className="rounded-[12px] bg-[#FFF9EB] border border-[#765B48]/12 p-3 text-[11px] leading-[1.55] text-[#765B48] break-keep">
                          회원 식별, 주문 및 배송 처리, 포인트 적립 내역 관리를 위해 이름, 이메일, 연락처 및 배송 주소 정보를 안전하게 보관하며 제3자에게 임의로 제공하지 않습니다.
                        </div>
                      )}

                      <label className="flex items-center gap-2.5 cursor-pointer select-none">
                        <input
                          type="checkbox"
                          checked={onboardingMarketingAgreed}
                          onChange={(e) => setOnboardingMarketingAgreed(e.target.checked)}
                          className="h-4 w-4 rounded accent-[#765B48] cursor-pointer"
                        />
                        <span className="text-[#765B48]">
                          <strong className="text-[#7E624D]">[선택]</strong> 신상 슬라임 · 할인 혜택 소식 받기
                        </span>
                      </label>
                    </div>
                  </div>

                  {onboardingError && (
                    <p role="alert" className="text-xs font-medium text-[#B91C1C] break-keep">
                      {onboardingError}
                    </p>
                  )}

                  <button
                    type="submit"
                    disabled={
                      onboardingSaving || !onboardingTermsAgreed || !onboardingPrivacyAgreed
                    }
                    className="w-full min-h-[48px] rounded-[18px] bg-[#765B48] py-3 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-45 disabled:cursor-not-allowed"
                  >
                    {onboardingSaving
                      ? '가입 처리 중...'
                      : `동의하고 +${WELCOME_SIGNUP_POINTS.toLocaleString('ko-KR')}P 받으며 가입 완료`}
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      try {
                        window.localStorage.setItem(`mallang_onboarding_dismissed_v1:${user.uid}`, '1');
                      } catch {
                        // Ignore storage errors in private mode
                      }
                      setOnboardingModalOpen(false);
                    }}
                    className="w-full py-1.5 text-center text-xs font-medium text-[#7E624D] hover:text-[#553F30] cursor-pointer"
                  >
                    나중에 마무리하기
                  </button>
                </form>
              </>
            )}
          </div>
        </div>
      )}

      {/* ALL REVIEWS MODAL */}
      {reviewsModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="전체 고객 후기"
        >
          <div
            className="fixed inset-0 bg-[#553F30]/35 backdrop-blur-md"
            onClick={() => setReviewsModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 flex max-h-[86dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] shadow-2xl">
            {/* Header */}
            <div className="border-b border-[#765B48]/14 bg-[#F7E6A1] px-5 py-4 sm:px-7 sm:py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#765B48]">
                    말랑상점 예시 후기 · 고객 후기
                  </div>
                  <h2 className="mt-0.5 font-display text-2xl text-[#553F30]">
                    전체 리뷰 ({allReviews.length}건)
                  </h2>
                  <p className="mt-1 text-xs text-[#765B48] break-keep">
                    기본 등록된 리뷰는 예시 후기입니다 · 평균 만족도{' '}
                    <strong className="text-[#553F30]">{averageRatingText} / 5.0</strong> · 재구매율{' '}
                    <strong className="text-[#553F30]">94%</strong> (예시 수치)
                  </p>
                </div>

                <button
                  type="button"
                  aria-label="리뷰 창 닫기"
                  onClick={() => setReviewsModalOpen(false)}
                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Filter Tabs + Write Review Button */}
              <div className="mt-4 flex flex-wrap items-center justify-between gap-2.5">
                <div className="flex flex-wrap gap-2">
                  {(
                    [
                      { key: 'all', label: `전체 (${allReviews.length})` },
                      {
                        key: 'slime',
                        label: `슬라임 (${allReviews.filter((r) => r.category === 'slime').length})`,
                      },
                      {
                        key: 'wakppu',
                        label: `왁뿌볼 (${allReviews.filter((r) => r.category === 'wakppu').length})`,
                      },
                      {
                        key: 'set',
                        label: `세트 (${allReviews.filter((r) => r.category === 'set').length})`,
                      },
                    ] as const
                  ).map((tab) => {
                    const active = reviewFilter === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        onClick={() => setReviewFilter(tab.key)}
                        className={`min-h-[44px] rounded-[14px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#765B48] text-[#FFF9EB]'
                            : 'border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-white'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                <button
                  type="button"
                  onClick={() => openReviewComposer()}
                  className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[14px] bg-[#765B48] px-4 py-2 text-sm sm:text-xs font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                >
                  <PenLine className="h-4 w-4" />
                  <span>후기 작성하기</span>
                </button>
              </div>
            </div>

            {/* Scrollable Review Cards */}
            <div className="flex-1 overflow-y-auto p-5 sm:p-7">
              <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                {filteredModalReviews.map((review) => {
                  const isOwner = Boolean(user && review.userId === user.uid);
                  const isConfirming = confirmDeleteReviewId === review.id;
                  return (
                    <article
                      key={review.id}
                      className="flex flex-col justify-between rounded-[22px] border border-[#765B48]/15 bg-white/85 p-5"
                    >
                      <div>
                        <div className="flex items-center justify-between gap-2">
                          <span
                            aria-label={`별점 5점 만점에 ${review.ratingStars}점`}
                            className="text-sm tracking-wider text-[#E0A82E]"
                          >
                            {'★'.repeat(review.ratingStars)}
                            {'☆'.repeat(5 - review.ratingStars)}
                          </span>
                          <div className="flex items-center gap-1.5">
                            {review.isUserCreated ? (
                              <span className="rounded-[9px] bg-[#F3D1DC] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#553F30]">
                                NEW
                              </span>
                            ) : (
                              <span className="rounded-[8px] border border-[#765B48]/18 bg-[#FFF9EB] px-2 py-0.5 text-[10px] font-semibold text-[#7E624D]">
                                예시 후기
                              </span>
                            )}
                            {review.isBest && (
                              <span className="rounded-[9px] bg-[#F7E6A1] px-2 py-0.5 text-[10px] font-bold tracking-wide text-[#553F30]">
                                BEST
                              </span>
                            )}
                            <span className="text-xs font-medium text-[#7E624D] tabular-nums">
                              {review.rating}
                            </span>
                          </div>
                        </div>

                        <p className="mt-3 whitespace-pre-line text-[14px] leading-[1.72] text-[#553F30] break-keep">
                          “{review.quote}”
                        </p>
                      </div>

                      <div className="mt-4 border-t border-[#765B48]/12 pt-3">
                        <div className="flex items-center justify-between gap-2">
                          <div className="text-xs font-semibold text-[#553F30] truncate">
                            {review.author}{' '}
                            <span className="font-normal text-[#7E624D]">· {review.role}</span>
                          </div>
                          {isOwner && !isConfirming && (
                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={() => openReviewEditor(review)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-[9px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-[11px] font-semibold text-[#765B48] hover:bg-[#F7E6A1] hover:text-[#553F30] transition-colors cursor-pointer"
                              >
                                <Pencil className="h-3 w-3" />
                                수정
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteReviewId(review.id)}
                                className="inline-flex min-h-[30px] items-center gap-1 rounded-[9px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-[11px] font-semibold text-[#7E624D] hover:border-[#B91C1C]/35 hover:text-[#B91C1C] transition-colors cursor-pointer"
                              >
                                <Trash2 className="h-3 w-3" />
                                삭제
                              </button>
                            </div>
                          )}
                        </div>

                        {isOwner && isConfirming && (
                          <div className="mt-2 flex items-center justify-between gap-2 rounded-[12px] bg-[#F3D1DC]/35 px-2.5 py-1.5 text-[11px]">
                            <span className="font-medium text-[#553F30]">후기를 삭제할까요?</span>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                disabled={deletingReviewId === review.id}
                                onClick={() => handleDeleteReview(review.id)}
                                className="min-h-[30px] rounded-[8px] bg-[#B91C1C] px-2.5 py-1 font-semibold text-white hover:bg-[#991B1B] cursor-pointer disabled:opacity-50"
                              >
                                {deletingReviewId === review.id ? '삭제 중' : '삭제'}
                              </button>
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteReviewId(null)}
                                className="min-h-[30px] rounded-[8px] border border-[#765B48]/20 bg-white px-2.5 py-1 font-semibold text-[#553F30] hover:bg-[#FFF9EB] cursor-pointer"
                              >
                                취소
                              </button>
                            </div>
                          </div>
                        )}

                        <div className="mt-1 flex items-center justify-between text-[11px] text-[#7E624D]">
                          <span>구매 제품: {review.product}</span>
                          <span className="tabular-nums">{review.date}</span>
                        </div>
                      </div>
                    </article>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* DEDICATED CATEGORY PRODUCT SHOWCASE MODAL (Filtered view when selecting 전체메뉴/슬라임/왁뿌볼/세트) */}
      {categoryModalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="선택한 카테고리 제품 보기"
        >
          <div
            className="fixed inset-0 bg-[#553F30]/40 backdrop-blur-md"
            onClick={() => setCategoryModalOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 flex max-h-[88dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] shadow-2xl">
            {/* Warm Butter Yellow Header */}
            <div className="border-b border-[#765B48]/14 bg-[#F7E6A1] px-5 py-4 sm:px-7 sm:py-5">
              <div className="flex items-start justify-between gap-4">
                <div className="min-w-0">
                  <div className="text-xs font-semibold text-[#765B48]">
                    말랑상점 ·{' '}
                    {selectedCategory === 'slime'
                      ? '슬라임'
                      : selectedCategory === 'wakppu'
                        ? '왁뿌볼'
                        : selectedCategory === 'set'
                          ? '세트'
                          : '전체 메뉴'}
                  </div>
                  <h2 className="mt-0.5 font-display text-2xl text-[#553F30]">
                    {selectedCategory === 'slime'
                      ? `수제 슬라임 (${filteredProducts.length}종)`
                      : selectedCategory === 'wakppu'
                        ? `수제 왁뿌볼 (${filteredProducts.length}종)`
                        : selectedCategory === 'set'
                          ? `세트 상품 (${filteredProducts.length}종)`
                          : `전체 메뉴 (${filteredProducts.length}종)`}
                  </h2>
                  <p className="mt-1 text-xs text-[#765B48] break-keep">
                    {selectedCategory === 'slime'
                      ? '클리어 · 버터 · 밀크 클라우드 · 피치 슈가 크런치까지 수제 슬라임만 모아 보여 드려요.'
                      : selectedCategory === 'wakppu'
                        ? '얇은 왁스 껍질이 바삭하게 깨지는 반전 촉감, 수제 왁뿌볼만 모아 보여 드려요.'
                        : selectedCategory === 'set'
                          ? '단품 대비 10% 할인 시그니처 세트와 5% 내 맘대로 골라 담기 세트를 만나 보세요.'
                          : '말랑상점의 모든 슬라임, 왁뿌볼, 세트 상품을 한눈에 둘러보세요.'}
                  </p>
                </div>

                <button
                  type="button"
                  aria-label="제품 창 닫기"
                  onClick={() => setCategoryModalOpen(false)}
                  className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                >
                  <X className="h-5 w-5" />
                </button>
              </div>

              {/* Category Switcher Tabs inside Window */}
              <div className="mt-4 flex flex-wrap gap-2">
                {(
                  [
                    { key: 'all', label: `전체 메뉴 (${PRODUCTS.length})` },
                    {
                      key: 'slime',
                      label: `슬라임 (${PRODUCTS.filter((p) => p.category === 'slime').length})`,
                    },
                    {
                      key: 'wakppu',
                      label: `왁뿌볼 (${PRODUCTS.filter((p) => p.category === 'wakppu').length})`,
                    },
                    {
                      key: 'set',
                      label: `세트 (${PRODUCTS.filter((p) => p.category === 'set').length})`,
                    },
                  ] as const
                ).map((tab) => {
                  const active = selectedCategory === tab.key;
                  return (
                    <button
                      key={tab.key}
                      type="button"
                      onClick={() => setSelectedCategory(tab.key)}
                      className={`min-h-[44px] rounded-[14px] px-4 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#765B48] text-[#FFF9EB]'
                          : 'border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-white'
                      }`}
                    >
                      {tab.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Filtered Circular Product Showcase Grid */}
            <div className="flex-1 overflow-y-auto p-6 sm:p-8">
              <div
                className={`grid gap-x-6 gap-y-8 sm:gap-x-8 sm:gap-y-10 ${
                  filteredProducts.length === 1
                    ? 'mx-auto max-w-xs grid-cols-1'
                    : filteredProducts.length === 2
                      ? 'mx-auto max-w-lg grid-cols-2'
                      : filteredProducts.length === 3
                        ? 'grid-cols-2 sm:grid-cols-3'
                        : 'grid-cols-2 sm:grid-cols-4'
                }`}
              >
                {filteredProducts.map((product) => {
                  const isCustomCard = product.id === 'custom-diy-set';
                  return (
                    <div key={product.id} className="relative flex flex-col items-center">
                      <button
                        type="button"
                        onClick={() => openProductDetail(product)}
                        aria-label={`${product.shopTitle} 상세 소개 및 구매하기`}
                        className="group flex w-full flex-col items-center text-center cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-[#765B48] rounded-[24px]"
                      >
                        <ProductImage
                          src={product.image}
                          alt={product.name}
                          fallbackGradient={product.fallbackGradient}
                          title={product.name}
                          aspectClass="aspect-square"
                          imageClass={product.circleImageClass}
                        />

                        <h3 className="mt-3.5 text-[15px] font-semibold text-[#553F30] group-hover:underline underline-offset-4 decoration-[#765B48]/45 break-keep">
                          {product.shopTitle}
                        </h3>

                        <p className="mt-0.5 text-[11px] text-[#7E624D] break-keep">
                          {product.textureLevel}
                        </p>

                        <div className="mt-1 flex items-center justify-center gap-1.5 text-sm tabular-nums">
                          {product.originalPrice && (
                            <span className="text-xs text-[#7E624D] line-through">
                              {formatKRW(product.originalPrice)}
                            </span>
                          )}
                          <span className="font-semibold text-[#765B48]">
                            {formatKRW(product.price)}
                            {isCustomCard ? '~' : ''}
                          </span>
                        </div>
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* WISHLIST COLLECTION MODAL (찜한 상품 모아보기) */}
      {wishlistOpen && (
        <div
          className="fixed inset-0 z-[55] flex items-center justify-center p-3 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label="찜한 상품 모아보기"
        >
          <div
            className="fixed inset-0 bg-[#553F30]/40 backdrop-blur-md"
            onClick={() => setWishlistOpen(false)}
            aria-hidden="true"
          />

          <div className="relative z-10 flex max-h-[86dvh] w-full max-w-2xl flex-col overflow-hidden rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] shadow-2xl">
            <div className="border-b border-[#765B48]/14 bg-[#F7E6A1] px-5 py-4 sm:px-6 sm:py-5 flex items-start justify-between gap-4">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-[#765B48]">
                  찜한 상품
                </div>
                <h2 className="mt-0.5 font-display text-2xl text-[#553F30]">
                  찜한 상품 ({wishlistProducts.length})
                </h2>
                <p className="mt-1 text-xs text-[#765B48]">
                  {user
                    ? '로그인한 계정에 안전하게 저장되어 언제든 다시 확인할 수 있어요.'
                    : '비회원 찜 목록은 페이지를 나가면 초기화됩니다. 로그인하면 계속 저장돼요.'}
                </p>
              </div>

              <button
                type="button"
                aria-label="찜한 상품 창 닫기"
                onClick={() => setWishlistOpen(false)}
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[14px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-5 sm:p-6">
              {wishlistProducts.length === 0 ? (
                <div className="py-12 text-center">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-[#F3D1DC]/55 text-[#B4536F] border border-[#B4536F]/20">
                    <Heart className="h-6 w-6" />
                  </div>
                  <h3 className="mt-4 text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                    아직 찜한 상품이 없어요
                  </h3>
                  <p className="mt-1.5 text-sm text-[#7E624D] break-keep">
                    마음에 드는 슬라임이나 왁뿌볼의 하트를 눌러 나만의 목록에 모아 보세요.
                  </p>
                  <button
                    type="button"
                    onClick={() => {
                      setWishlistOpen(false);
                      scrollToSection('collection');
                    }}
                    className="mt-6 inline-flex min-h-[44px] items-center justify-center rounded-[16px] bg-[#765B48] px-6 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                  >
                    전체 제품 둘러보기
                  </button>
                </div>
              ) : (
                <div className="space-y-3">
                  {wishlistProducts.map((product) => (
                    <div
                      key={product.id}
                      className="flex flex-col gap-3 sm:flex-row sm:items-center justify-between rounded-[20px] border border-[#765B48]/15 bg-white/85 p-3.5 sm:p-4"
                    >
                      <button
                        type="button"
                        onClick={() => openProductDetail(product)}
                        className="flex items-center gap-3.5 text-left min-w-0 flex-1 group cursor-pointer"
                      >
                        <SafeImage
                          src={product.image}
                          alt={product.name}
                          variant="thumb"
                          fallbackTitle={product.name}
                          fallbackGradient={product.fallbackGradient}
                          className="h-16 w-16 shrink-0 rounded-[14px] object-cover border border-[#765B48]/12"
                        />
                        <div className="min-w-0">
                          <div className="text-[11px] font-medium text-[#7E624D]">
                            {product.categoryLabel} · {product.textureLevel}
                          </div>
                          <h3 className="mt-0.5 truncate text-sm sm:text-[15px] font-semibold text-[#553F30] group-hover:underline underline-offset-4">
                            {product.name}
                          </h3>
                          <div className="mt-1 flex items-center gap-1.5 text-xs tabular-nums">
                            {product.originalPrice && (
                              <span className="text-[#7E624D] line-through">
                                {formatKRW(product.originalPrice)}
                              </span>
                            )}
                            <span className="font-bold text-[#553F30]">
                              {formatKRW(product.price)}
                              {product.id === 'custom-diy-set' ? '~' : ''}
                            </span>
                            {product.discountRate && (
                              <span className="font-semibold text-[#B4536F]">
                                {product.discountRate}
                              </span>
                            )}
                          </div>
                        </div>
                      </button>

                      <div className="flex items-center justify-end gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() =>
                            product.id === 'custom-diy-set'
                              ? openProductDetail(product)
                              : handleAddToCart(product, false)
                          }
                          className="inline-flex min-h-[44px] whitespace-nowrap items-center gap-1.5 rounded-[13px] bg-[#F7E6A1] border border-[#765B48]/20 px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                        >
                          <ShoppingBag className="h-4 w-4" />
                          <span>
                            {product.id === 'custom-diy-set' ? '구성 고르기' : '장바구니 담기'}
                          </span>
                        </button>
                        <button
                          type="button"
                          aria-label={`${product.name} 찜 해제`}
                          onClick={(e) => toggleWishlist(product, e)}
                          className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[13px] border border-[#B4536F]/30 bg-[#F3D1DC]/55 text-[#B4536F] hover:bg-[#B4536F] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                        >
                          <Heart className="h-4 w-4" fill="currentColor" />
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {wishlistProducts.length > 0 && (
              <div className="border-t border-[#765B48]/14 bg-[#F7E6A1]/28 px-5 py-4 sm:px-6 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <span className="block text-[11px] text-[#7E624D]">
                    찜한 상품 {wishlistProducts.length}종 합계
                  </span>
                  <span className="text-base font-bold text-[#553F30] tabular-nums">
                    {formatKRW(wishlistSubtotal)}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={handleAddAllWishlistToCart}
                  className="inline-flex min-h-[44px] whitespace-nowrap items-center gap-2 rounded-[16px] bg-[#765B48] px-5 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                >
                  <ShoppingBag className="h-4 w-4" />
                  <span>전체 장바구니 담기 ({wishlistProducts.length}종)</span>
                </button>
              </div>
            )}
          </div>
        </div>
      )}

      {/* PRODUCT DETAIL & PURCHASE MODAL (hocslime.co.kr/shop style) */}
      {selectedProduct && (
        <div
          className="fixed inset-0 z-[60] flex items-center justify-center p-2.5 sm:p-5"
          role="dialog"
          aria-modal="true"
          aria-label={`${selectedProduct.name} 상품 상세 소개 및 구매`}
        >
          <div
            className="fixed inset-0 bg-[#553F30]/40 backdrop-blur-md"
            onClick={() => setSelectedProduct(null)}
            aria-hidden="true"
          />

          <div className="relative z-10 flex max-h-[90dvh] w-full max-w-4xl flex-col overflow-hidden rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] shadow-2xl">
            {/* Top Bar */}
            <div className="flex items-center justify-between gap-3 border-b border-[#765B48]/14 bg-[#F7E6A1]/65 px-4 py-3 sm:px-7 sm:py-3.5">
              <div className="flex items-center gap-1.5 text-xs font-medium text-[#765B48] truncate min-w-0">
                <span>말랑상점</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                <span>{selectedProduct.categoryLabel}</span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
                <span className="font-semibold text-[#553F30] truncate">
                  {selectedProduct.name}
                </span>
              </div>

              <button
                type="button"
                aria-label="상품 상세 닫기"
                onClick={() => setSelectedProduct(null)}
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[12px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Scrollable Body */}
            <div
              ref={detailModalBodyRef}
              className="flex-1 overflow-y-auto p-5 sm:p-7 space-y-8"
            >
              {/* Top Product Summary & Purchase Box */}
              {(() => {
                const isCustomDiySet = selectedProduct.id === 'custom-diy-set';
                const customPickedGallery = selectedCustomItems
                  .map((item, slotIdx) =>
                    item
                      ? {
                          slotIdx,
                          src: item.image,
                          caption: `선택 ${slotIdx + 1} · ${item.name}`,
                        }
                      : null
                  )
                  .filter(
                    (entry): entry is { slotIdx: number; src: string; caption: string } =>
                      Boolean(entry)
                  );
                const activeGallery = isCustomDiySet
                  ? customPickedGallery
                  : selectedProduct.gallery;
                const safeDetailImgIdx =
                  activeGallery.length > 0
                    ? Math.min(detailImageIdx, activeGallery.length - 1)
                    : 0;
                const mainPreviewSrc =
                  selectedProduct.category === 'wakppu'
                    ? selectedProduct.image
                    : activeGallery[safeDetailImgIdx]?.src ?? selectedProduct.image;
                const mainPreviewAlt =
                  selectedProduct.category === 'wakppu'
                    ? selectedProduct.name
                    : activeGallery[safeDetailImgIdx]?.caption ?? selectedProduct.name;

                const displayOriginalPrice = isCustomDiySet
                  ? isCustomSetComplete
                    ? customSetOriginalPrice
                    : pickedCustomCount === 0
                      ? selectedProduct.originalPrice
                      : undefined
                  : selectedProduct.originalPrice;
                const displayUnitPrice = isCustomDiySet
                  ? isCustomSetComplete
                    ? customSetFinalPrice
                    : pickedCustomCount === 0
                      ? selectedProduct.price
                      : customSetSelectedSum
                  : selectedProduct.price;
                const totalOriginalPrice = displayOriginalPrice
                  ? displayOriginalPrice * detailQty
                  : undefined;
                const totalFinalPrice = displayUnitPrice * detailQty;
                const totalDiscountAmount = totalOriginalPrice
                  ? Math.max(0, totalOriginalPrice - totalFinalPrice)
                  : 0;
                const discountRateLabel = selectedProduct.discountRate;

                const handlePickCustomProduct = (productId: string) => {
                  const targetSlot = activeCustomSlot;
                  const nextIds: [string | null, string | null, string | null] = [
                    customSetIds[0],
                    customSetIds[1],
                    customSetIds[2],
                  ];
                  nextIds[targetSlot] = productId;
                  setCustomSetIds(nextIds);

                  // Preview the newly picked slot in the left gallery
                  const nextGalleryIndex = nextIds
                    .slice(0, targetSlot + 1)
                    .filter(Boolean).length - 1;
                  setDetailImageIdx(Math.max(0, nextGalleryIndex));

                  const nextEmptySlot = nextIds.findIndex((id) => id === null);
                  if (nextEmptySlot !== -1) {
                    setActiveCustomSlot(nextEmptySlot as 0 | 1 | 2);
                  } else {
                    setActiveCustomSlot(((targetSlot + 1) % 3) as 0 | 1 | 2);
                  }
                };

                const handleClearCustomSlot = (
                  slotIdx: 0 | 1 | 2,
                  e: React.MouseEvent
                ) => {
                  e.stopPropagation();
                  const nextIds: [string | null, string | null, string | null] = [
                    customSetIds[0],
                    customSetIds[1],
                    customSetIds[2],
                  ];
                  nextIds[slotIdx] = null;
                  setCustomSetIds(nextIds);
                  setActiveCustomSlot(slotIdx);
                  setDetailImageIdx(0);
                };

                return (
                  <div className="grid grid-cols-1 gap-6 md:grid-cols-12 md:gap-8">
                    {/* Left: Circular Product-Only Gallery */}
                    <div className="min-w-0 md:col-span-5 flex flex-col items-center justify-start space-y-4 md:pt-2">
                      <div className="relative mx-auto aspect-square w-full max-w-[260px] sm:max-w-[300px] overflow-hidden rounded-full border-2 border-[#765B48]/18 bg-white ring-4 ring-[#F7E6A1]/45 shadow-sm">
                        <SafeImage
                          src={mainPreviewSrc}
                          alt={mainPreviewAlt}
                          variant="product"
                          loading="eager"
                          fallbackTitle={selectedProduct.name}
                          fallbackGradient={selectedProduct.fallbackGradient}
                          className={`h-full w-full object-cover ${
                            mainPreviewSrc === PRODUCT_IMAGES.setBest ||
                            mainPreviewSrc === PRODUCT_IMAGES.setCustomDiy
                              ? 'object-[50%_52%] scale-[1.0]'
                              : mainPreviewSrc === PRODUCT_IMAGES.slimeClear ||
                                  mainPreviewSrc === PRODUCT_IMAGES.slimeButter ||
                                  mainPreviewSrc === PRODUCT_IMAGES.slimeCloud ||
                                  mainPreviewSrc === PRODUCT_IMAGES.slimePeachCrunch
                                ? 'object-center scale-[1.22]'
                                : 'object-center scale-[1.06]'
                          }`}
                        />
                      </div>

                      {selectedProduct.category === 'wakppu' ? (
                        <div className="flex flex-col items-center gap-2">
                          <span className="text-[11px] font-medium text-[#7E624D]">
                            다른 색상 왁뿌볼 바로가기
                          </span>
                          <div className="flex flex-wrap items-center justify-center gap-3">
                            {wakppuProducts.map((item) => {
                              const active = item.id === selectedProduct.id;
                              return (
                                <button
                                  key={item.id}
                                  type="button"
                                  onClick={() => openProductDetail(item)}
                                  aria-label={`${item.name} 보러 가기`}
                                  aria-current={active ? 'true' : undefined}
                                  className="group flex flex-col items-center gap-1.5 cursor-pointer"
                                >
                                  <div
                                    className={`h-16 w-16 overflow-hidden rounded-full border-2 transition-all ${
                                      active
                                        ? 'border-[#765B48] ring-2 ring-[#F7E6A1] shadow-xs'
                                        : 'border-[#765B48]/20 opacity-80 group-hover:opacity-100 group-hover:border-[#765B48]'
                                    }`}
                                  >
                                    <SafeImage
                                      src={item.image}
                                      alt={item.name}
                                      variant="thumb"
                                      fallbackTitle={item.name}
                                      fallbackGradient={item.fallbackGradient}
                                      className="h-full w-full object-cover object-center scale-[1.12] transition-transform duration-200 group-hover:scale-[1.18]"
                                    />
                                  </div>
                                  <span
                                    className={`text-[11px] transition-colors ${
                                      active
                                        ? 'font-bold text-[#553F30]'
                                        : 'font-medium text-[#7E624D] group-hover:text-[#553F30]'
                                    }`}
                                  >
                                    {item.name.replace(' 왁뿌볼', '')}
                                  </span>
                                </button>
                              );
                            })}
                          </div>
                        </div>
                      ) : isCustomDiySet ? (
                        customPickedGallery.length > 0 && (
                          <div className="flex flex-col items-center gap-2">
                            <span className="text-[11px] font-medium text-[#7E624D]">
                              내가 고른 구성 미리보기
                            </span>
                            <div className="flex flex-wrap items-center justify-center gap-2.5">
                              {customPickedGallery.map((img, idx) => {
                                const active = safeDetailImgIdx === idx;
                                return (
                                  <button
                                    key={`${img.slotIdx}-${img.src}`}
                                    type="button"
                                    onClick={() => setDetailImageIdx(idx)}
                                    aria-label={img.caption}
                                    className={`h-14 w-14 sm:h-16 sm:w-16 overflow-hidden rounded-full border-2 transition-all cursor-pointer ${
                                      active
                                        ? 'border-[#765B48] ring-2 ring-[#F7E6A1] shadow-xs'
                                        : 'border-[#765B48]/20 opacity-75 hover:opacity-100'
                                    }`}
                                  >
                                    <SafeImage
                                      src={img.src}
                                      alt={img.caption}
                                      variant="thumb"
                                      fallbackTitle={img.caption}
                                      className="h-full w-full object-cover object-center scale-[1.12]"
                                    />
                                  </button>
                                );
                              })}
                            </div>
                          </div>
                        )
                      ) : (
                        activeGallery.length > 1 && (
                          <div className="flex flex-wrap items-center justify-center gap-2.5">
                            {activeGallery.map((img, idx) => {
                              const active = safeDetailImgIdx === idx;
                              return (
                                <button
                                  key={`${img.src}-${idx}`}
                                  type="button"
                                  onClick={() => setDetailImageIdx(idx)}
                                  aria-label={img.caption}
                                  className={`h-14 w-14 sm:h-16 sm:w-16 overflow-hidden rounded-full border-2 transition-all cursor-pointer ${
                                    active
                                      ? 'border-[#765B48] ring-2 ring-[#F7E6A1] shadow-xs'
                                      : 'border-[#765B48]/20 opacity-75 hover:opacity-100'
                                  }`}
                                >
                                  <SafeImage
                                    src={img.src}
                                    alt={img.caption}
                                    variant="thumb"
                                    fallbackTitle={img.caption}
                                    className={`h-full w-full object-cover ${
                                      img.src === PRODUCT_IMAGES.setBest ||
                                      img.src === PRODUCT_IMAGES.setCustomDiy
                                        ? 'object-[50%_52%] scale-[1.0]'
                                        : 'object-center scale-[1.12]'
                                    }`}
                                  />
                                </button>
                              );
                            })}
                          </div>
                        )
                      )}
                    </div>

                    {/* Right: Specs & Purchase Controls (or Custom Set Option Picker) */}
                    <div className="flex min-w-0 flex-col justify-between md:col-span-7">
                      <div>
                        <div className="flex flex-wrap items-center gap-2 text-xs text-[#7E624D]">
                          <span className="font-semibold text-[#765B48]">
                            {selectedProduct.categoryLabel}
                          </span>
                          <span aria-hidden="true">·</span>
                          <span>KC 안전 기준 안내(예시)</span>
                          <span aria-hidden="true">·</span>
                          <span>핸드메이드</span>
                        </div>

                        <h2 className="mt-1.5 font-display text-2xl sm:text-3xl text-[#553F30]">
                          {selectedProduct.name}
                        </h2>
                        <p className="mt-2 text-sm leading-[1.65] text-[#765B48] break-keep">
                          {selectedProduct.description}
                        </p>


                        {isCustomDiySet ? (
                          <div className="mt-4 space-y-5 rounded-[20px] border border-[#765B48]/16 bg-white/85 p-4 sm:p-5">
                            {/* 3 Circular Slots (선택 1 / 선택 2 / 선택 3) */}
                            <div>
                              <div className="mb-3 flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#553F30]">
                                  내가 고른 3개 제품
                                </span>
                                <span className="text-[11px] text-[#7E624D] tabular-nums">
                                  {pickedCustomCount} / 3 선택 · 중복 가능
                                </span>
                              </div>
                              <div className="grid grid-cols-3 gap-3">
                                {([0, 1, 2] as const).map((slotIdx) => {
                                  const item = selectedCustomItems[slotIdx];
                                  const isSlotActive = activeCustomSlot === slotIdx;
                                  const galleryPos = customPickedGallery.findIndex(
                                    (entry) => entry.slotIdx === slotIdx
                                  );
                                  return (
                                    <div
                                      key={slotIdx}
                                      className="flex flex-col items-center text-center"
                                    >
                                      <div className="relative">
                                        {item && (
                                          <button
                                            type="button"
                                            aria-label={`선택 ${slotIdx + 1} (${item.name}) 취소`}
                                            onClick={(e) =>
                                              handleClearCustomSlot(slotIdx, e)
                                            }
                                            className="absolute -top-1 -right-1 z-10 inline-flex h-7 w-7 min-h-0 min-w-0 items-center justify-center rounded-full border border-[#765B48]/25 bg-[#FFF9EB] text-[#765B48] shadow-xs hover:border-[#B91C1C]/40 hover:bg-[#FEE2E2] hover:text-[#B91C1C] transition-colors cursor-pointer"
                                          >
                                            <Trash2 className="h-3.5 w-3.5" />
                                          </button>
                                        )}

                                        <button
                                          type="button"
                                          aria-pressed={isSlotActive}
                                          onClick={() => {
                                            setActiveCustomSlot(slotIdx);
                                            if (galleryPos >= 0) {
                                              setDetailImageIdx(galleryPos);
                                            }
                                          }}
                                          className={`flex h-[74px] w-[74px] sm:h-[82px] sm:w-[82px] items-center justify-center overflow-hidden rounded-full transition-all cursor-pointer ${
                                            item
                                              ? isSlotActive
                                                ? 'border-2 border-[#765B48] ring-3 ring-[#F7E6A1] shadow-xs'
                                                : 'border-2 border-[#765B48]/25 hover:border-[#765B48]/60'
                                              : isSlotActive
                                                ? 'border-2 border-dashed border-[#765B48] bg-[#F7E6A1]/45 text-[#553F30]'
                                                : 'border-2 border-dashed border-[#765B48]/28 bg-[#FFF9EB] text-[#7E624D] hover:border-[#765B48]/55'
                                          }`}
                                        >
                                          {item ? (
                                            <SafeImage
                                              src={item.image}
                                              alt={item.name}
                                              variant="thumb"
                                              fallbackTitle={item.name}
                                              fallbackGradient={item.fallbackGradient}
                                              className="h-full w-full object-cover scale-[1.12]"
                                            />
                                          ) : (
                                            <span className="text-xs font-bold">
                                              선택 {slotIdx + 1}
                                            </span>
                                          )}
                                        </button>
                                      </div>

                                      <span className="mt-2 w-full truncate text-[11px] font-semibold text-[#553F30]">
                                        {item ? getShortProductLabel(item) : `선택 ${slotIdx + 1}`}
                                      </span>
                                      <span className="text-[10px] text-[#765B48] tabular-nums">
                                        {item ? formatKRW(item.price) : '미선택'}
                                      </span>
                                    </div>
                                  );
                                })}
                              </div>
                            </div>

                            {/* All 7 Selectable Products (Circular Showcase Style) */}
                            <div className="space-y-4 border-t border-[#765B48]/10 pt-4">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-xs font-bold text-[#553F30]">
                                  선택 {activeCustomSlot + 1}에 담을 제품 고르기 (전체 7종)
                                </span>
                              </div>

                              {/* Slime 4종 */}
                              <div>
                                <div className="mb-2.5 text-[11px] font-semibold text-[#7E624D]">
                                  슬라임 4종 (150ml)
                                </div>
                                <div className="grid grid-cols-2 sm:grid-cols-4 gap-x-2.5 gap-y-3">
                                  {customSlimeOptions.map((item) => {
                                    const pickedCount = customSetIds.filter(
                                      (id) => id === item.id
                                    ).length;
                                    const isCurrentSlotItem =
                                      customSetIds[activeCustomSlot] === item.id;
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handlePickCustomProduct(item.id)}
                                        className="group flex flex-col items-center text-center cursor-pointer"
                                      >
                                        <div className="relative w-full max-w-[76px]">
                                          <div
                                            className={`aspect-square w-full overflow-hidden rounded-full border-2 bg-[#FFF9EB] transition-all ${
                                              isCurrentSlotItem
                                                ? 'border-[#765B48] ring-3 ring-[#F7E6A1] shadow-xs'
                                                : pickedCount > 0
                                                  ? 'border-[#765B48]/55'
                                                  : 'border-[#765B48]/16 group-hover:border-[#765B48]/60'
                                            }`}
                                          >
                                            <SafeImage
                                              src={item.image}
                                              alt={item.name}
                                              variant="thumb"
                                              fallbackTitle={item.name}
                                              fallbackGradient={item.fallbackGradient}
                                              className="h-full w-full object-cover scale-[1.2] transition-transform duration-200 group-hover:scale-[1.28]"
                                            />
                                          </div>
                                          {pickedCount > 0 && (
                                            <span className="absolute -top-1 -right-1 rounded-full bg-[#765B48] px-1.5 py-0.5 text-[10px] font-bold text-[#FFF9EB] tabular-nums shadow-xs">
                                              ×{pickedCount}
                                            </span>
                                          )}
                                        </div>
                                        <span className="mt-1.5 w-full truncate text-[11px] font-semibold text-[#553F30] group-hover:underline underline-offset-2">
                                          {getShortProductLabel(item)}
                                        </span>
                                        <span className="text-[10px] text-[#765B48] tabular-nums">
                                          {formatKRW(item.price)}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>

                              {/* Wakppu 3종 */}
                              <div>
                                <div className="mb-2.5 text-[11px] font-semibold text-[#7E624D]">
                                  왁뿌볼 3종 (2개입)
                                </div>
                                <div className="grid grid-cols-3 gap-x-3 gap-y-3 sm:grid-cols-4">
                                  {customWakppuOptions.map((item) => {
                                    const pickedCount = customSetIds.filter(
                                      (id) => id === item.id
                                    ).length;
                                    const isCurrentSlotItem =
                                      customSetIds[activeCustomSlot] === item.id;
                                    return (
                                      <button
                                        key={item.id}
                                        type="button"
                                        onClick={() => handlePickCustomProduct(item.id)}
                                        className="group flex flex-col items-center text-center cursor-pointer"
                                      >
                                        <div className="relative w-full max-w-[76px]">
                                          <div
                                            className={`aspect-square w-full overflow-hidden rounded-full border-2 bg-[#FFF9EB] transition-all ${
                                              isCurrentSlotItem
                                                ? 'border-[#765B48] ring-3 ring-[#F6C6AD]/70 shadow-xs'
                                                : pickedCount > 0
                                                  ? 'border-[#765B48]/55'
                                                  : 'border-[#765B48]/16 group-hover:border-[#765B48]/60'
                                            }`}
                                          >
                                            <SafeImage
                                              src={item.image}
                                              alt={item.name}
                                              variant="thumb"
                                              fallbackTitle={item.name}
                                              fallbackGradient={item.fallbackGradient}
                                              className="h-full w-full object-cover scale-[1.08] transition-transform duration-200 group-hover:scale-[1.15]"
                                            />
                                          </div>
                                          {pickedCount > 0 && (
                                            <span className="absolute -top-1 -right-1 rounded-full bg-[#765B48] px-1.5 py-0.5 text-[10px] font-bold text-[#FFF9EB] tabular-nums shadow-xs">
                                              ×{pickedCount}
                                            </span>
                                          )}
                                        </div>
                                        <span className="mt-1.5 w-full truncate text-[11px] font-semibold text-[#553F30] group-hover:underline underline-offset-2">
                                          {item.name.replace(' 왁뿌볼', '')}
                                        </span>
                                        <span className="text-[10px] text-[#765B48] tabular-nums">
                                          {formatKRW(item.price)}
                                        </span>
                                      </button>
                                    );
                                  })}
                                </div>
                              </div>
                            </div>

                            {/* Live Summary Strip */}
                            <div className="rounded-[14px] bg-[#FFF9EB] border border-[#765B48]/12 px-3.5 py-2.5 text-xs">
                              <div className="text-[11px] font-semibold text-[#7E624D]">
                                선택한 구성 ({pickedCustomCount}/3)
                              </div>
                              <div className="mt-0.5 font-bold text-[#553F30] break-keep">
                                {pickedCustomCount > 0
                                  ? formatCustomSelectionSummary(pickedCustomItems, false)
                                  : '아래 7종 중에서 원하는 제품 3개를 골라 주세요.'}
                              </div>
                            </div>
                          </div>
                        ) : (
                          /* Hocslime-style Spec Table */
                          <dl className="mt-4 divide-y divide-[#765B48]/10 rounded-[18px] border border-[#765B48]/14 bg-white/80 px-4 text-xs">
                            <div className="grid grid-cols-3 gap-2 py-2.5">
                              <dt className="font-semibold text-[#7E624D]">용량 · 구성</dt>
                              <dd className="col-span-2 text-[#553F30]">{selectedProduct.volume}</dd>
                            </div>
                            <div className="grid grid-cols-3 gap-2 py-2.5">
                              <dt className="font-semibold text-[#7E624D]">향기</dt>
                              <dd className="col-span-2 text-[#553F30]">{selectedProduct.scent}</dd>
                            </div>
                            <div className="grid grid-cols-3 gap-2 py-2.5">
                              <dt className="font-semibold text-[#7E624D]">베이스</dt>
                              <dd className="col-span-2 text-[#553F30]">{selectedProduct.baseType}</dd>
                            </div>
                            <div className="grid grid-cols-3 gap-2 py-2.5">
                              <dt className="font-semibold text-[#7E624D]">촉감 · 사운드</dt>
                              <dd className="col-span-2 text-[#553F30]">
                                {selectedProduct.stickiness}
                              </dd>
                            </div>
                            <div className="grid grid-cols-3 gap-2 py-2.5">
                              <dt className="font-semibold text-[#7E624D]">기본 동봉</dt>
                              <dd className="col-span-2 text-[#553F30]">
                                {selectedProduct.category === 'wakppu'
                                  ? '보관 안내 카드'
                                  : '전용 액티베이터 + 보관 안내 카드'}
                              </dd>
                            </div>
                          </dl>
                        )}
                      </div>

                      {/* Quantity & Checkout CTAs */}
                      <div className="mt-5 space-y-3 border-t border-[#765B48]/14 pt-4">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <div className="inline-flex items-center gap-1 rounded-[14px] border border-[#765B48]/20 bg-white p-1">
                            <button
                              type="button"
                              aria-label="수량 줄이기"
                              onClick={() => setDetailQty((q) => Math.max(1, q - 1))}
                              className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-[#553F30] hover:bg-[#F7E6A1] cursor-pointer"
                            >
                              <Minus className="h-4 w-4" />
                            </button>
                            <span className="min-w-[30px] text-center text-sm font-bold text-[#553F30] tabular-nums">
                              {detailQty}
                            </span>
                            <button
                              type="button"
                              aria-label="수량 늘리기"
                              onClick={() => setDetailQty((q) => Math.min(20, q + 1))}
                              className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] items-center justify-center rounded-[10px] text-[#553F30] hover:bg-[#F7E6A1] cursor-pointer"
                            >
                              <Plus className="h-4 w-4" />
                            </button>
                          </div>

                          <div className="text-right">
                            <span className="block text-[11px] font-medium text-[#7E624D]">
                              총 상품 금액
                            </span>
                            {totalOriginalPrice && totalDiscountAmount > 0 && (
                              <div className="mt-0.5 flex flex-wrap items-center justify-end gap-1.5 text-xs tabular-nums">
                                <span className="text-[#7E624D] line-through">
                                  정가 {formatKRW(totalOriginalPrice)}
                                  {isCustomDiySet && pickedCustomCount === 0 ? '~' : ''}
                                </span>
                                <span className="font-bold text-[#B4536F]">
                                  {discountRateLabel ? `${discountRateLabel} ` : ''}(-{formatKRW(totalDiscountAmount)}
                                  {isCustomDiySet && pickedCustomCount === 0 ? '~' : ''})
                                </span>
                              </div>
                            )}
                            <span className="mt-0.5 block text-xl font-bold text-[#553F30] tabular-nums">
                              {formatKRW(totalFinalPrice)}
                              {isCustomDiySet && pickedCustomCount === 0 ? '~' : ''}
                            </span>
                            {isCustomDiySet && !isCustomSetComplete && (
                              <span className="mt-0.5 block text-[11px] text-[#7E624D]">
                                {pickedCustomCount === 0
                                  ? '3개 선택 시 정가 합계에서 5% 자동 할인'
                                  : `${3 - pickedCustomCount}개 더 선택 시 정가에서 5% 자동 할인`}
                              </span>
                            )}
                          </div>
                        </div>
                        <p className="text-right text-[11px] text-[#7E624D]">
                          30,000원 이상 무료 배송 · 평균 2~3일 도착
                        </p>

                        <div className="flex items-center gap-2.5">
                          <button
                            type="button"
                            aria-label={
                              wishlistIds.includes(selectedProduct.id)
                                ? `${selectedProduct.name} 찜 해제`
                                : `${selectedProduct.name} 찜하기`
                            }
                            aria-pressed={wishlistIds.includes(selectedProduct.id)}
                            onClick={(e) => toggleWishlist(selectedProduct, e)}
                            className={`inline-flex h-[46px] w-[46px] shrink-0 items-center justify-center rounded-[16px] border transition-all duration-150 active:scale-95 cursor-pointer ${
                              wishlistIds.includes(selectedProduct.id)
                                ? 'border-[#B4536F]/35 bg-[#F3D1DC] text-[#B4536F]'
                                : 'border-[#765B48]/22 bg-[#FFF9EB] text-[#765B48] hover:border-[#B4536F]/35 hover:text-[#B4536F]'
                            }`}
                          >
                            <Heart
                              className="h-5 w-5"
                              fill={wishlistIds.includes(selectedProduct.id) ? 'currentColor' : 'none'}
                            />
                          </button>

                          <div className="grid flex-1 grid-cols-2 gap-2.5">
                            <button
                              type="button"
                              onClick={() => {
                                if (isCustomDiySet && !isCustomSetComplete) {
                                  showToast(
                                    `내 맘대로 세트는 제품을 ${3 - pickedCustomCount}개 더 선택해 주세요.`
                                  );
                                  return;
                                }
                                const itemToAdd = isCustomDiySet
                                  ? buildCustomSetProduct()
                                  : selectedProduct;
                                handleAddToCart(itemToAdd, false, detailQty);
                                setSelectedProduct(null);
                              }}
                              className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] border border-[#765B48]/25 bg-[#F7E6A1] px-4 py-2.5 text-sm font-semibold text-[#553F30] hover:bg-[#F6C6AD]/60 transition-colors cursor-pointer ${
                                isCustomDiySet && !isCustomSetComplete ? 'opacity-65' : ''
                              }`}
                            >
                              <ShoppingBag className="h-4 w-4 shrink-0" />
                              <span>장바구니 담기</span>
                            </button>

                            <button
                              type="button"
                              onClick={() => {
                                if (isCustomDiySet && !isCustomSetComplete) {
                                  showToast(
                                    `내 맘대로 세트는 제품을 ${3 - pickedCustomCount}개 더 선택해 주세요.`
                                  );
                                  return;
                                }
                                const itemToAdd = isCustomDiySet
                                  ? buildCustomSetProduct()
                                  : selectedProduct;
                                handleAddToCart(itemToAdd, true, detailQty);
                                setSelectedProduct(null);
                              }}
                              className={`inline-flex min-h-[46px] items-center justify-center gap-1.5 rounded-[16px] bg-[#765B48] px-4 py-2.5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer ${
                                isCustomDiySet && !isCustomSetComplete ? 'opacity-65' : ''
                              }`}
                            >
                              <CreditCard className="h-4 w-4 shrink-0" />
                              <span>바로 구매하기</span>
                            </button>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })()}

              {/* Detail Tabs (상품 상세 / 구매 전 필독사항 / 상품 후기) */}
              <div className="border-t border-[#765B48]/14 pt-6">
                <div
                  className="flex flex-wrap gap-2 border-b border-[#765B48]/12 pb-3"
                  role="tablist"
                  aria-label="상품 상세 정보 탭"
                >
                  {(
                    [
                      { key: 'detail', label: '상품 상세 소개' },
                      { key: 'guide', label: '구매 전 필독 사항' },
                      { key: 'reviews', label: `상품 후기 (${productDetailReviews.length})` },
                    ] as const
                  ).map((tab) => {
                    const active = detailTab === tab.key;
                    return (
                      <button
                        key={tab.key}
                        type="button"
                        role="tab"
                        aria-selected={active}
                        onClick={() => setDetailTab(tab.key)}
                        className={`min-h-[44px] rounded-[14px] px-4 py-2 text-sm font-semibold transition-colors cursor-pointer ${
                          active
                            ? 'bg-[#765B48] text-[#FFF9EB]'
                            : 'border border-[#765B48]/18 bg-white text-[#765B48] hover:bg-[#F7E6A1]/45'
                        }`}
                      >
                        {tab.label}
                      </button>
                    );
                  })}
                </div>

                {detailTab === 'detail' && (
                  <div className="mt-6 space-y-6">
                    <div className="rounded-[22px] border border-[#765B48]/14 bg-white/80 p-5 sm:p-7">
                      <span className="text-xs font-semibold text-[#7E624D]">
                        상세 설명
                      </span>
                      <h3 className="mt-1 text-xl sm:text-[22px] font-bold leading-[1.4] tracking-[-0.02em] text-[#553F30] break-keep">
                        {selectedProduct.detailHeadline}
                      </h3>
                      <p className="mt-3 text-sm sm:text-[15px] leading-[1.8] text-[#765B48] break-keep">
                        {selectedProduct.detailStory}
                      </p>

                      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
                        {selectedProduct.detailPoints.map((pt, idx) => (
                          <div
                            key={pt}
                            className="rounded-[16px] border border-[#765B48]/12 bg-[#FFF9EB] p-4"
                          >
                            <span className="text-xs font-bold tracking-[0.04em] text-[#765B48]">
                              POINT 0{idx + 1}
                            </span>
                            <p className="mt-1 text-xs sm:text-sm leading-[1.6] text-[#553F30] break-keep">
                              {pt}
                            </p>
                          </div>
                        ))}
                      </div>
                    </div>

                    {/* Visual Showcase Images inside Detail Page */}
                    {selectedProduct.category === 'wakppu' ? (
                      <div className="space-y-6">
                        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                          <figure className="overflow-hidden rounded-[20px] border border-[#765B48]/14 bg-white p-2.5">
                            <div className="aspect-[4/3] overflow-hidden rounded-[14px] bg-[#FFF9EB]">
                              <SafeImage
                                src={selectedProduct.image}
                                alt={`${selectedProduct.name} 실물 구성`}
                                variant="product"
                                fallbackTitle={selectedProduct.name}
                                fallbackGradient={selectedProduct.fallbackGradient}
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <figcaption className="mt-2 px-1 text-xs font-medium text-[#765B48]">
                              {selectedProduct.name} 실물 구성
                            </figcaption>
                          </figure>
                          <figure className="overflow-hidden rounded-[20px] border border-[#765B48]/14 bg-white p-2.5">
                            <div className="aspect-[4/3] overflow-hidden rounded-[14px] bg-[#FFF9EB]">
                              <SafeImage
                                src={PRODUCT_IMAGES.sceneCozyDesk}
                                alt="책상 위 자연광 왁뿌볼 연출 컷"
                                variant="product"
                                fallbackTitle="책상 위 자연광 연출 컷"
                                fallbackGradient={selectedProduct.fallbackGradient}
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <figcaption className="mt-2 px-1 text-xs font-medium text-[#765B48]">
                              책상 위 자연광 연출 컷
                            </figcaption>
                          </figure>
                        </div>

                        <div className="space-y-3">
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <h4 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                              다른 색상 왁뿌볼도 만나 보세요
                            </h4>
                            <span className="text-xs text-[#7E624D]">
                              사진을 누르면 해당 상품으로 이동해요
                            </span>
                          </div>
                          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                            {wakppuProducts
                              .filter((item) => item.id !== selectedProduct.id)
                              .map((otherWakppu) => (
                                <button
                                  key={otherWakppu.id}
                                  type="button"
                                  onClick={() => openProductDetail(otherWakppu)}
                                  className="group overflow-hidden rounded-[20px] border border-[#765B48]/14 bg-white p-2.5 text-left transition-all duration-200 hover:-translate-y-0.5 hover:border-[#765B48]/35 hover:shadow-md cursor-pointer focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-[#765B48]"
                                >
                                  <div className="aspect-[4/3] overflow-hidden rounded-[14px] bg-[#FFF9EB]">
                                    <SafeImage
                                      src={otherWakppu.image}
                                      alt={otherWakppu.name}
                                      variant="product"
                                      fallbackTitle={otherWakppu.name}
                                      fallbackGradient={otherWakppu.fallbackGradient}
                                      className="h-full w-full object-cover transition-transform duration-300 group-hover:scale-[1.04]"
                                    />
                                  </div>
                                  <div className="mt-2.5 flex items-center justify-between gap-2 px-1">
                                    <div className="min-w-0">
                                      <div className="text-sm font-semibold text-[#553F30] group-hover:underline underline-offset-4 decoration-[#765B48]/45 truncate">
                                        {otherWakppu.shopTitle}
                                      </div>
                                      <div className="mt-0.5 text-xs text-[#7E624D] tabular-nums">
                                        {formatKRW(otherWakppu.price)} · {otherWakppu.scent}
                                      </div>
                                    </div>
                                    <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#F7E6A1]/65 text-[#553F30] transition-colors group-hover:bg-[#765B48] group-hover:text-[#FFF9EB]">
                                      <ChevronRight className="h-4 w-4" />
                                    </span>
                                  </div>
                                </button>
                              ))}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
                        {selectedProduct.gallery.slice(0, 2).map((img) => (
                          <figure
                            key={img.caption}
                            className="overflow-hidden rounded-[20px] border border-[#765B48]/14 bg-white p-2.5"
                          >
                            <div className="aspect-[4/3] overflow-hidden rounded-[14px]">
                              <SafeImage
                                src={img.src}
                                alt={img.caption}
                                variant="product"
                                fallbackTitle={img.caption}
                                fallbackGradient={selectedProduct.fallbackGradient}
                                className="h-full w-full object-cover"
                              />
                            </div>
                            <figcaption className="mt-2 px-1 text-xs font-medium text-[#765B48]">
                              {img.caption}
                            </figcaption>
                          </figure>
                        ))}
                      </div>
                    )}

                    {selectedProduct.category === 'wakppu' && (
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => {
                            setSelectedProduct(null);
                            setCategoryModalOpen(false);
                            scrollToSection('wakppu-playground');
                          }}
                          className="min-h-[44px] rounded-[14px] border border-[#765B48]/25 bg-[#FFF9EB] px-4 py-2 text-sm sm:text-xs font-semibold text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer"
                        >
                          체험존에서 먼저 눌러보기
                        </button>
                      </div>
                    )}
                  </div>
                )}

                {detailTab === 'guide' && (
                  <div className="mt-6 space-y-4">
                    {/* KC Safety & Age Verification Strip */}
                    <div className="rounded-[22px] border border-[#765B48]/14 bg-[#D8EFE5]/35 p-4 sm:p-5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <div className="flex items-center gap-2 text-sm font-bold text-[#2E6248]">
                          <ShieldCheck className="h-4 w-4 shrink-0" />
                          <span>KC 안전 기준 안내(예시) · 권장 연령 만 8세 이상</span>
                        </div>
                        <span className="text-xs font-semibold text-[#553F30] tabular-nums">
                          예시 인증번호 CB064R1824-6001
                        </span>
                      </div>
                      <p className="mt-2 text-xs leading-[1.65] text-[#553F30]/90 break-keep">
                        어린이제품 안전특별법 유해물질·붕소 기준을 반영한 시연용 안전 안내이며, 표기된 인증번호는 예시입니다. 만 3세 미만 사용을 금지하며, 만 8세 미만 어린이는 보호자 동반 지도 하에 사용해 주세요. (절대 섭취 금지)
                      </p>
                    </div>

                    <div className="rounded-[22px] border border-[#765B48]/14 bg-white/85 p-5 sm:p-6">
                      <h3 className="text-base sm:text-lg font-bold tracking-[-0.015em] text-[#553F30]">
                        구매 전 꼭 확인해 주세요
                      </h3>
                      <ul className="mt-3 space-y-2.5 text-sm leading-[1.7] text-[#765B48]">
                        {selectedProduct.careNotes.map((note) => (
                          <li key={note} className="flex items-start gap-2">
                            <Check className="mt-1 h-4 w-4 shrink-0 text-[#765B48]" />
                            <span className="break-keep">{note}</span>
                          </li>
                        ))}
                      </ul>
                    </div>

                    {/* Interactive Melted / Hard Slime Emergency Guide inside Detail Modal */}
                    {selectedProduct.category !== 'wakppu' && (
                      <div className="rounded-[22px] border border-[#765B48]/14 bg-[#FFF9EB] p-5">
                        <div className="flex flex-wrap items-center justify-between gap-3">
                          <h4 className="text-[15px] sm:text-base font-bold tracking-[-0.015em] text-[#553F30]">
                            배송 직후 슬라임 응급처치 가이드
                          </h4>
                          <div className="inline-flex flex-wrap items-center gap-2 rounded-[12px] border border-[#765B48]/15 bg-[#F7E6A1]/35 p-1">
                            <button
                              type="button"
                              onClick={() => setSlimeCareMode('melted')}
                              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[9px] px-3.5 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                                slimeCareMode === 'melted'
                                  ? 'bg-[#765B48] text-[#FFF9EB]'
                                  : 'text-[#765B48] hover:text-[#553F30]'
                              }`}
                            >
                              <Sun className="h-3.5 w-3.5" />
                              <span>녹았을 때</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setSlimeCareMode('hard')}
                              className={`inline-flex min-h-[44px] items-center gap-1.5 rounded-[9px] px-3.5 py-2 text-sm sm:text-xs font-semibold transition-colors cursor-pointer ${
                                slimeCareMode === 'hard'
                                  ? 'bg-[#765B48] text-[#FFF9EB]'
                                  : 'text-[#765B48] hover:text-[#553F30]'
                              }`}
                            >
                              <Snowflake className="h-3.5 w-3.5" />
                              <span>딱딱할 때</span>
                            </button>
                          </div>
                        </div>
                        <div className="mt-3 text-sm sm:text-xs leading-[1.7] text-[#765B48] break-keep">
                          <div className="font-semibold text-[#553F30] mb-1">
                            {slimeCareMode === 'melted'
                              ? '슬라임이 녹았을 때 (끈적거릴 때)'
                              : '슬라임이 딱딱할 때 (끊어질 때)'}
                          </div>
                          <p>
                            {slimeCareMode === 'melted'
                              ? '여름철이나 실내 열기로 묽어졌다면 찬물로 손을 깨끗이 씻은 뒤, 동봉된 전용 액티베이터를 1~2방울씩 나눠 넣으며 천천히 반죽해 주세요. 서늘한 곳에 10분 정도 두면 다시 쫀쫀해집니다.'
                              : '겨울철 낮은 기온으로 굳었다면 뚜껑을 닫은 채 실온에서 30분~1시간 정도 자연 해동한 뒤 따뜻한 손으로 천천히 주물러 주세요. 그래도 뻑뻑하다면 글리세린을 1~2방울씩 섞어 주면 금방 말랑해집니다.'}
                          </p>
                        </div>
                      </div>
                    )}

                    <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                      <div className="rounded-[18px] border border-[#765B48]/14 bg-[#F7E6A1]/30 p-4 text-xs leading-[1.7] text-[#553F30]">
                        <div className="font-semibold">배송 및 출고 안내</div>
                        <p className="mt-1 text-[#765B48]">
                          결제 완료 후 작업실 검수 및 완충 포장을 거쳐 평균 2~3일 이내 도착합니다. 30,000원 이상 구매 시 무료 배송입니다.
                        </p>
                      </div>
                      <div className="rounded-[18px] border border-[#765B48]/14 bg-[#F3D1DC]/30 p-4 text-xs leading-[1.7] text-[#553F30]">
                        <div className="font-semibold">교환 및 AS 안내</div>
                        <p className="mt-1 text-[#765B48]">
                          용기 파손·누수·오배송 시 수령 후 7일 이내 사진과 함께 문의해 주시면 100% 무상 재발송해 드립니다.
                        </p>
                      </div>
                    </div>
                  </div>
                )}

                {detailTab === 'reviews' && (
                  <div className="mt-6 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2 rounded-[18px] border border-[#765B48]/14 bg-[#F7E6A1]/35 px-4 py-3">
                      <div className="min-w-0">
                        <div className="text-xs sm:text-sm font-semibold text-[#553F30]">
                          {selectedProduct.name} 후기 ({productDetailReviews.length}건)
                        </div>
                        <div className="mt-0.5 text-[11px] text-[#7E624D]">
                          기본 노출 리뷰는 예시 후기입니다.
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => openReviewComposer(selectedProduct.id)}
                        className="inline-flex min-h-[44px] items-center gap-1.5 rounded-[13px] bg-[#765B48] px-4 py-2 text-sm sm:text-xs font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer"
                      >
                        <PenLine className="h-4 w-4" />
                        <span>이 제품 후기 작성하기</span>
                      </button>
                    </div>

                    {productDetailReviews.map((review) => {
                      const isOwner = Boolean(user && review.userId === user.uid);
                      const isConfirming = confirmDeleteReviewId === review.id;
                      return (
                        <article
                          key={review.id}
                          className="rounded-[18px] border border-[#765B48]/14 bg-white/85 p-5"
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-sm tracking-wider text-[#E0A82E]">
                              {'★'.repeat(review.ratingStars)}
                              {'☆'.repeat(5 - review.ratingStars)}
                            </span>
                            <div className="flex items-center gap-2">
                              {review.isUserCreated ? (
                                <span className="rounded-[8px] bg-[#F3D1DC] px-2 py-0.5 text-[10px] font-bold text-[#553F30]">
                                  NEW
                                </span>
                              ) : (
                                <span className="rounded-[8px] border border-[#765B48]/18 bg-[#FFF9EB] px-2 py-0.5 text-[10px] font-semibold text-[#7E624D]">
                                  예시 후기
                                </span>
                              )}
                              <span className="text-xs text-[#7E624D] tabular-nums">
                                {review.date}
                              </span>
                            </div>
                          </div>
                          <p className="mt-3 whitespace-pre-line text-sm leading-[1.75] text-[#553F30] break-keep">
                            “{review.quote}”
                          </p>
                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 text-xs text-[#7E624D]">
                            <div>
                              <strong className="text-[#553F30]">{review.author}</strong> · {review.role} ·{' '}
                              {review.product}
                            </div>
                            {isOwner && !isConfirming && (
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  onClick={() => openReviewEditor(review)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-[9px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-xs font-semibold text-[#765B48] hover:bg-[#F7E6A1] hover:text-[#553F30] transition-colors cursor-pointer"
                                >
                                  <Pencil className="h-3.5 w-3.5" />
                                  수정
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteReviewId(review.id)}
                                  className="inline-flex min-h-[36px] items-center gap-1 rounded-[9px] border border-[#765B48]/18 bg-[#FFF9EB] px-2.5 py-1 text-xs font-semibold text-[#7E624D] hover:border-[#B91C1C]/35 hover:text-[#B91C1C] transition-colors cursor-pointer"
                                >
                                  <Trash2 className="h-3.5 w-3.5" />
                                  삭제
                                </button>
                              </div>
                            )}
                          </div>

                          {isOwner && isConfirming && (
                            <div className="mt-2.5 flex flex-wrap items-center justify-between gap-2 rounded-[12px] bg-[#F3D1DC]/35 px-3 py-2 text-xs">
                              <span className="font-medium text-[#553F30]">이 후기를 삭제할까요?</span>
                              <div className="flex items-center gap-2">
                                <button
                                  type="button"
                                  disabled={deletingReviewId === review.id}
                                  onClick={() => handleDeleteReview(review.id)}
                                  className="min-h-[36px] rounded-[8px] bg-[#B91C1C] px-3 py-1 text-xs font-semibold text-white hover:bg-[#991B1B] cursor-pointer disabled:opacity-50"
                                >
                                  {deletingReviewId === review.id ? '삭제 중' : '삭제'}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setConfirmDeleteReviewId(null)}
                                  className="min-h-[36px] rounded-[8px] border border-[#765B48]/20 bg-white px-3 py-1 text-xs font-semibold text-[#553F30] hover:bg-[#FFF9EB] cursor-pointer"
                                >
                                  취소
                                </button>
                              </div>
                            </div>
                          )}
                        </article>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        </div>
      )}

      {/* CUSTOMER REVIEW COMPOSER / EDITOR MODAL */}
      {reviewFormOpen && (
        <div
          className="fixed inset-0 z-[65] flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label={editingReviewId ? '고객 후기 수정' : '고객 후기 작성'}
        >
          <div
            className="fixed inset-0 bg-[#553F30]/40 backdrop-blur-md"
            onClick={() => {
              if (!reviewSubmitting) setReviewFormOpen(false);
            }}
            aria-hidden="true"
          />

          <div className="relative z-10 flex max-h-[90dvh] w-full max-w-lg flex-col overflow-hidden rounded-[28px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] shadow-2xl">
            <div className="border-b border-[#765B48]/14 bg-[#F7E6A1] px-5 py-4 sm:px-6 flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-[11px] font-semibold text-[#765B48]">
                  상품 후기
                </div>
                <h2 className="mt-0.5 text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                  {editingReviewId ? '작성한 후기 수정하기' : '말랑한 후기 작성하기'}
                </h2>
              </div>
              <button
                type="button"
                aria-label="후기 작성 창 닫기"
                disabled={reviewSubmitting}
                onClick={() => setReviewFormOpen(false)}
                className="inline-flex h-11 w-11 min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-[13px] border border-[#765B48]/20 bg-[#FFF9EB] text-[#553F30] hover:bg-[#765B48] hover:text-[#FFF9EB] transition-colors cursor-pointer disabled:opacity-50"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            <div className="overflow-y-auto p-6">
              {!user ? (
                <div className="space-y-5 text-center py-4">
                  <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-[20px] bg-[#F7E6A1]/80 text-[#553F30] border border-[#765B48]/15">
                    <LogIn className="h-6 w-6" />
                  </div>
                  <div>
                    <h3 className="text-lg sm:text-xl font-bold tracking-[-0.02em] text-[#553F30]">
                      로그인 후 후기를 작성할 수 있어요
                    </h3>
                    <p className="mt-2 text-sm leading-[1.7] text-[#765B48] break-keep">
                      Google 계정으로 로그인하면 작성한 후기가 안전하게 저장되며,
                      언제든지 내 후기를 수정하거나 삭제할 수 있습니다.
                    </p>
                  </div>

                  {authError && (
                    <p role="alert" className="text-xs font-medium text-[#B91C1C]">
                      {authError}
                    </p>
                  )}

                  <button
                    type="button"
                    disabled={authLoading}
                    onClick={handleGoogleSignIn}
                    className="inline-flex min-h-[48px] w-full items-center justify-center gap-2 rounded-[16px] bg-[#765B48] px-5 py-3 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                  >
                    <LogIn className="h-4 w-4" />
                    <span>
                      {authLoading ? '로그인 연결 중...' : 'Google 계정으로 로그인하고 작성하기'}
                    </span>
                  </button>
                </div>
              ) : (
                <form onSubmit={handleSubmitReview} className="space-y-4">
                  {/* Product Selector */}
                  <div>
                    <label
                      htmlFor="review-product-select"
                      className="block text-xs font-semibold text-[#553F30]"
                    >
                      후기 작성 상품
                    </label>
                    <select
                      id="review-product-select"
                      value={reviewProductId}
                      disabled={Boolean(editingReviewId)}
                      onChange={(e) => setReviewProductId(e.target.value)}
                      className="mt-1.5 w-full rounded-[14px] border border-[#765B48]/22 bg-white px-3.5 py-2.5 text-sm text-[#553F30] focus:border-[#765B48] focus:outline-none disabled:bg-[#F7E6A1]/25 disabled:text-[#7E624D]"
                    >
                      {PRODUCTS.map((p) => (
                        <option key={p.id} value={p.id}>
                          [{p.categoryLabel}] {p.name}
                        </option>
                      ))}
                    </select>
                    {editingReviewId && (
                      <p className="mt-1 text-[11px] text-[#7E624D]">
                        수정 시 구매 상품은 변경할 수 없습니다.
                      </p>
                    )}
                  </div>

                  {/* Interactive Star Rating */}
                  <div>
                    <span className="block text-xs font-semibold text-[#553F30]">
                      만족도 별점
                    </span>
                    <div className="mt-1.5 flex items-center justify-between gap-2 rounded-[14px] border border-[#765B48]/18 bg-white px-4 py-2.5">
                      <div className="flex items-center gap-1" role="radiogroup" aria-label="별점 선택">
                        {[1, 2, 3, 4, 5].map((star) => {
                          const active = star <= reviewRatingStars;
                          return (
                            <button
                              key={star}
                              type="button"
                              role="radio"
                              aria-checked={reviewRatingStars === star}
                              aria-label={`${star}점`}
                              onClick={() => setReviewRatingStars(star)}
                              className={`min-h-[36px] min-w-[32px] text-2xl leading-none transition-transform duration-150 hover:scale-110 cursor-pointer ${
                                active ? 'text-[#E0A82E]' : 'text-[#765B48]/25'
                              }`}
                            >
                              ★
                            </button>
                          );
                        })}
                      </div>
                      <span className="text-xs font-semibold text-[#765B48]">
                        {REVIEW_RATING_LABELS[reviewRatingStars]}
                      </span>
                    </div>
                  </div>

                  {/* Author Nickname & Context Tag */}
                  <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
                    <div>
                      <label
                        htmlFor="review-author-input"
                        className="block text-xs font-semibold text-[#553F30]"
                      >
                        표시 닉네임
                      </label>
                      <input
                        id="review-author-input"
                        type="text"
                        maxLength={40}
                        value={reviewAuthor}
                        onChange={(e) => setReviewAuthor(e.target.value)}
                        placeholder="예: 김*연 또는 말랑러버"
                        className="mt-1.5 w-full rounded-[14px] border border-[#765B48]/22 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                      />
                    </div>
                    <div>
                      <label
                        htmlFor="review-role-input"
                        className="block text-xs font-semibold text-[#553F30]"
                      >
                        한 줄 소개
                      </label>
                      <input
                        id="review-role-input"
                        type="text"
                        maxLength={40}
                        value={reviewRole}
                        onChange={(e) => setReviewRole(e.target.value)}
                        placeholder="예: 힐링용 구매"
                        className="mt-1.5 w-full rounded-[14px] border border-[#765B48]/22 bg-white px-3.5 py-2.5 text-sm text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                      />
                    </div>
                  </div>

                  {/* Quick Role Presets */}
                  <div className="flex flex-wrap gap-1.5">
                    {REVIEW_ROLE_PRESETS.map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        onClick={() => setReviewRole(preset)}
                        className={`min-h-[32px] rounded-[11px] px-2.5 py-1 text-[11px] font-medium transition-colors cursor-pointer ${
                          reviewRole === preset
                            ? 'bg-[#765B48] text-[#FFF9EB]'
                            : 'border border-[#765B48]/18 bg-white text-[#765B48] hover:bg-[#F7E6A1]/50'
                        }`}
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  {/* Review Quote Textarea */}
                  <div>
                    <div className="flex items-center justify-between">
                      <label
                        htmlFor="review-quote-input"
                        className="block text-xs font-semibold text-[#553F30]"
                      >
                        후기 내용
                      </label>
                      <span className="text-[11px] text-[#7E624D] tabular-nums">
                        {reviewQuote.trim().length} / 400자
                      </span>
                    </div>
                    <textarea
                      id="review-quote-input"
                      rows={4}
                      maxLength={400}
                      value={reviewQuote}
                      onChange={(e) => setReviewQuote(e.target.value)}
                      placeholder="촉감, 향기, 기포 소리나 왁뿌볼이 깨질 때의 느낌 등 솔직한 경험을 5자 이상 남겨 주세요."
                      className="mt-1.5 w-full resize-none rounded-[14px] border border-[#765B48]/22 bg-white px-3.5 py-2.5 text-sm leading-[1.65] text-[#553F30] placeholder:text-[#7E624D]/60 focus:border-[#765B48] focus:outline-none"
                    />
                    <p className="mt-1 text-[11px] text-[#7E624D]">
                      작성자 이메일이나 개인정보는 공개되지 않으며, 닉네임과 후기만 노출됩니다.
                    </p>
                  </div>

                  {reviewFormError && (
                    <p role="alert" className="text-xs font-semibold text-[#B91C1C]">
                      {reviewFormError}
                    </p>
                  )}

                  <div className="flex gap-2.5 pt-1">
                    <button
                      type="button"
                      disabled={reviewSubmitting}
                      onClick={() => setReviewFormOpen(false)}
                      className="min-h-[46px] rounded-[15px] border border-[#765B48]/22 bg-white px-5 text-sm font-semibold text-[#765B48] hover:bg-[#F7E6A1]/40 transition-colors cursor-pointer disabled:opacity-50"
                    >
                      취소
                    </button>
                    <button
                      type="submit"
                      disabled={reviewSubmitting}
                      className="flex-1 min-h-[46px] rounded-[15px] bg-[#765B48] px-5 text-sm font-semibold text-[#FFF9EB] hover:bg-[#553F30] transition-colors cursor-pointer disabled:opacity-60"
                    >
                      {reviewSubmitting
                        ? '저장 중...'
                        : editingReviewId
                          ? '수정 내용 저장하기'
                          : '후기 등록하기'}
                    </button>
                  </div>
                </form>
              )}
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
