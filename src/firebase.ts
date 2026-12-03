import { initializeApp } from 'firebase/app';
import { PRODUCT_IMAGES } from './assets/images';
import {
  browserLocalPersistence,
  browserPopupRedirectResolver,
  browserSessionPersistence,
  getAuth,
  GoogleAuthProvider,
  indexedDBLocalPersistence,
  initializeAuth,
  inMemoryPersistence,
  reauthenticateWithPopup,
  signInWithPopup,
  signOut,
  type User,
} from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocFromServer,
  getFirestore,
  initializeFirestore,
  onSnapshot,
  query,
  serverTimestamp,
  setDoc,
  Timestamp,
  updateDoc,
  where,
  type Unsubscribe,
} from 'firebase/firestore';
import firebaseConfig from '../firebase-applet-config.json';

const app = initializeApp(firebaseConfig);

function createFirestoreDb() {
  try {
    return initializeFirestore(
      app,
      {
        experimentalAutoDetectLongPolling: true,
      },
      firebaseConfig.firestoreDatabaseId
    );
  } catch {
    return getFirestore(app, firebaseConfig.firestoreDatabaseId);
  }
}

function createAuthInstance() {
  try {
    return initializeAuth(app, {
      persistence: [
        indexedDBLocalPersistence,
        browserLocalPersistence,
        browserSessionPersistence,
        inMemoryPersistence,
      ],
      popupRedirectResolver: browserPopupRedirectResolver,
    });
  } catch {
    return getAuth(app);
  }
}

export const db = createFirestoreDb();
export const auth = createAuthInstance();
export const googleProvider = new GoogleAuthProvider();
googleProvider.setCustomParameters({ prompt: 'select_account' });

export function isEmbeddedInAppBrowser(): boolean {
  if (typeof navigator === 'undefined') return false;
  const ua = navigator.userAgent || '';
  return /KAKAOTALK|NAVER|Instagram|FBAN|FBAV|Line\/|DaumApps|Whale\/.*Mobile.*wv|; wv\)/i.test(ua);
}

export enum OperationType {
  CREATE = 'create',
  UPDATE = 'update',
  DELETE = 'delete',
  LIST = 'list',
  GET = 'get',
  WRITE = 'write',
}

export interface FirestoreErrorInfo {
  error: string;
  operationType: OperationType;
  path: string | null;
  authInfo: {
    userId?: string | null;
    email?: string | null;
    emailVerified?: boolean | null;
    isAnonymous?: boolean | null;
    tenantId?: string | null;
    providerInfo?: {
      providerId?: string | null;
      email?: string | null;
    }[];
  };
}

export function handleFirestoreError(
  error: unknown,
  operationType: OperationType,
  path: string | null
): never {
  const errInfo: FirestoreErrorInfo = {
    error: error instanceof Error ? error.message : String(error),
    authInfo: {
      userId: auth.currentUser?.uid,
      email: auth.currentUser?.email,
      emailVerified: auth.currentUser?.emailVerified,
      isAnonymous: auth.currentUser?.isAnonymous,
      tenantId: auth.currentUser?.tenantId,
      providerInfo:
        auth.currentUser?.providerData?.map((provider) => ({
          providerId: provider.providerId,
          email: provider.email,
        })) || [],
    },
    operationType,
    path,
  };
  console.error('Firestore Error: ', JSON.stringify(errInfo));
  throw new Error(JSON.stringify(errInfo));
}

async function testConnection() {
  try {
    await getDocFromServer(doc(db, 'test', 'connection'));
  } catch (error) {
    if (error instanceof Error && error.message.includes('the client is offline')) {
      console.error('Please check your Firebase configuration.');
    }
  }
}
void testConnection();

export type PaymentMethodType = '신용/체크카드' | '카카오페이' | '네이버페이' | '토스페이';
export type DeliveryStatusType = 'paid' | 'crafting' | 'packed' | 'shipping' | 'delivered';

export const WELCOME_SIGNUP_POINTS = 1000;

export interface UserProfileRecord {
  uid: string;
  displayName: string;
  email: string;
  phone: string;
  address: string;
  defaultPaymentMethod: PaymentMethodType;
  points: number;
  registrationCompleted: boolean;
  termsAgreed: boolean;
  privacyAgreed: boolean;
  marketingAgreed: boolean;
  welcomeBonusClaimed: boolean;
}

export interface OrderItemPayload {
  productId: string;
  name: string;
  image: string;
  unitPrice: number;
  originalUnitPrice?: number;
  discountRate?: string;
  quantity: number;
}

export interface FirestoreOrderRecord {
  id: string;
  orderNo: string;
  userId: string;
  trackingNo: string;
  createdAt: number;
  boostSeconds: number;
  deliveryStatus: DeliveryStatusType;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod: PaymentMethodType;
  items: OrderItemPayload[];
  subtotal: number;
  shippingFee: number;
  total: number;
  usedPoints?: number;
  earnedPoints?: number;
  deliveryMemo?: string;
}

export type ReviewCategoryType = 'slime' | 'wakppu' | 'set';

export interface FirestoreReviewRecord {
  id: string;
  userId: string;
  author: string;
  role: string;
  productId: string;
  product: string;
  category: ReviewCategoryType;
  ratingStars: number;
  quote: string;
  isPublic: boolean;
  createdAt: number;
  updatedAt: number;
}

const VALID_PAYMENT_METHODS: PaymentMethodType[] = [
  '신용/체크카드',
  '카카오페이',
  '네이버페이',
  '토스페이',
];

function sanitizePaymentMethod(value: string): PaymentMethodType {
  return VALID_PAYMENT_METHODS.includes(value as PaymentMethodType)
    ? (value as PaymentMethodType)
    : '카카오페이';
}

export async function signInWithGoogle() {
  return signInWithPopup(auth, googleProvider);
}

export async function reauthenticateWithGoogle(user: User) {
  const reauthProvider = new GoogleAuthProvider();
  reauthProvider.setCustomParameters({
    prompt: 'select_account',
    ...(user.email ? { login_hint: user.email } : {}),
  });
  return reauthenticateWithPopup(user, reauthProvider);
}

export async function signOutShopper() {
  return signOut(auth);
}

export async function ensureUserProfile(user: User): Promise<UserProfileRecord> {
  const path = `userProfiles/${user.uid}`;
  const ref = doc(db, 'userProfiles', user.uid);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const data = snap.data();
      return {
        uid: user.uid,
        displayName: String(data.displayName || user.displayName || '말랑상점 회원').slice(0, 60),
        email: String(data.email || user.email || '').slice(0, 120),
        phone: String(data.phone || '').slice(0, 24),
        address: String(data.address || '').slice(0, 200),
        defaultPaymentMethod: sanitizePaymentMethod(String(data.defaultPaymentMethod || '카카오페이')),
        points: Math.max(0, Math.floor(Number(data.points) || 0)),
        registrationCompleted: data.registrationCompleted === true,
        termsAgreed: data.termsAgreed === true,
        privacyAgreed: data.privacyAgreed === true,
        marketingAgreed: data.marketingAgreed === true,
        welcomeBonusClaimed: data.welcomeBonusClaimed === true,
      };
    }

    const fallbackName = (user.displayName || user.email?.split('@')[0] || '말랑상점 회원')
      .trim()
      .slice(0, 60);
    const emailVal = (user.email || 'member@mallangshop.kr').trim().slice(0, 120);
    const initialProfile = {
      uid: user.uid,
      displayName: fallbackName || '말랑상점 회원',
      email: emailVal,
      phone: '',
      address: '',
      defaultPaymentMethod: '카카오페이' as PaymentMethodType,
      points: 0,
      registrationCompleted: false,
      termsAgreed: false,
      privacyAgreed: false,
      marketingAgreed: false,
      welcomeBonusClaimed: false,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };

    await setDoc(ref, initialProfile);
    return {
      uid: user.uid,
      displayName: initialProfile.displayName,
      email: initialProfile.email,
      phone: '',
      address: '',
      defaultPaymentMethod: '카카오페이',
      points: 0,
      registrationCompleted: false,
      termsAgreed: false,
      privacyAgreed: false,
      marketingAgreed: false,
      welcomeBonusClaimed: false,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function updateUserProfileDetails(
  user: User,
  updates: {
    displayName: string;
    phone: string;
    address: string;
    defaultPaymentMethod: PaymentMethodType;
    existingProfile?: UserProfileRecord | null;
  }
): Promise<UserProfileRecord> {
  const path = `userProfiles/${user.uid}`;
  const ref = doc(db, 'userProfiles', user.uid);
  const cleanName = updates.displayName.trim().slice(0, 60) || '말랑상점 회원';
  const cleanPhone = updates.phone.trim().slice(0, 24);
  const cleanAddress = updates.address.trim().slice(0, 200);
  const cleanMethod = sanitizePaymentMethod(updates.defaultPaymentMethod);

  try {
    await updateDoc(ref, {
      displayName: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      defaultPaymentMethod: cleanMethod,
      updatedAt: serverTimestamp(),
    });
    const prev = updates.existingProfile;
    return {
      uid: user.uid,
      displayName: cleanName,
      email: (prev?.email || user.email || '').slice(0, 120),
      phone: cleanPhone,
      address: cleanAddress,
      defaultPaymentMethod: cleanMethod,
      points: Math.max(0, Math.floor(Number(prev?.points) || 0)),
      registrationCompleted: prev?.registrationCompleted === true,
      termsAgreed: prev?.termsAgreed === true,
      privacyAgreed: prev?.privacyAgreed === true,
      marketingAgreed: prev?.marketingAgreed === true,
      welcomeBonusClaimed: prev?.welcomeBonusClaimed === true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeMemberCheckoutProfileUpdate(
  user: User,
  updates: {
    displayName: string;
    phone: string;
    address: string;
    defaultPaymentMethod: PaymentMethodType;
    usedPoints?: number;
    earnedPoints: number;
  }
): Promise<UserProfileRecord> {
  const path = `userProfiles/${user.uid}`;
  const ref = doc(db, 'userProfiles', user.uid);
  const cleanName = updates.displayName.trim().slice(0, 60) || '말랑상점 회원';
  const cleanPhone = updates.phone.trim().slice(0, 24);
  const cleanAddress = updates.address.trim().slice(0, 200);
  const cleanMethod = sanitizePaymentMethod(updates.defaultPaymentMethod);
  const safeEarned = Math.min(100000, Math.max(0, Math.floor(Number(updates.earnedPoints) || 0)));

  try {
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    const existingPoints = Math.max(0, Math.floor(Number(data.points) || 0));
    const safeUsed = Math.min(
      existingPoints,
      Math.max(0, Math.floor(Number(updates.usedPoints) || 0))
    );
    const nextPoints = Math.min(10000000, Math.max(0, existingPoints - safeUsed + safeEarned));

    await updateDoc(ref, {
      displayName: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      defaultPaymentMethod: cleanMethod,
      points: nextPoints,
      updatedAt: serverTimestamp(),
    });
    return {
      uid: user.uid,
      displayName: cleanName,
      email: String(data.email || user.email || '').slice(0, 120),
      phone: cleanPhone,
      address: cleanAddress,
      defaultPaymentMethod: cleanMethod,
      points: nextPoints,
      registrationCompleted: data.registrationCompleted === true,
      termsAgreed: data.termsAgreed === true,
      privacyAgreed: data.privacyAgreed === true,
      marketingAgreed: data.marketingAgreed === true,
      welcomeBonusClaimed: data.welcomeBonusClaimed === true,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function completeMemberRegistrationInFirestore(
  user: User,
  payload: {
    displayName: string;
    phone: string;
    address: string;
    defaultPaymentMethod: PaymentMethodType;
    marketingAgreed: boolean;
  }
): Promise<{ profile: UserProfileRecord; awardedPoints: number }> {
  const path = `userProfiles/${user.uid}`;
  const ref = doc(db, 'userProfiles', user.uid);
  const cleanName = payload.displayName.trim().slice(0, 60) || '말랑상점 회원';
  const cleanPhone = payload.phone.trim().slice(0, 24);
  const cleanAddress = payload.address.trim().slice(0, 200);
  const cleanMethod = sanitizePaymentMethod(payload.defaultPaymentMethod);
  const marketing = Boolean(payload.marketingAgreed);

  try {
    const snap = await getDoc(ref);
    const data = snap.exists() ? snap.data() : {};
    const existingPoints = Math.max(0, Math.floor(Number(data.points) || 0));
    const alreadyClaimed = data.welcomeBonusClaimed === true;

    if (alreadyClaimed) {
      return {
        profile: {
          uid: user.uid,
          displayName: String(data.displayName || cleanName).slice(0, 60),
          email: String(data.email || user.email || '').slice(0, 120),
          phone: String(data.phone || cleanPhone).slice(0, 24),
          address: String(data.address || cleanAddress).slice(0, 200),
          defaultPaymentMethod: sanitizePaymentMethod(
            String(data.defaultPaymentMethod || cleanMethod)
          ),
          points: existingPoints,
          registrationCompleted: true,
          termsAgreed: true,
          privacyAgreed: true,
          marketingAgreed: data.marketingAgreed === true,
          welcomeBonusClaimed: true,
        },
        awardedPoints: 0,
      };
    }

    const nextPoints = Math.min(10000000, existingPoints + WELCOME_SIGNUP_POINTS);

    await updateDoc(ref, {
      displayName: cleanName,
      phone: cleanPhone,
      address: cleanAddress,
      defaultPaymentMethod: cleanMethod,
      points: nextPoints,
      registrationCompleted: true,
      termsAgreed: true,
      privacyAgreed: true,
      marketingAgreed: marketing,
      welcomeBonusClaimed: true,
      updatedAt: serverTimestamp(),
    });

    return {
      profile: {
        uid: user.uid,
        displayName: cleanName,
        email: String(data.email || user.email || '').slice(0, 120),
        phone: cleanPhone,
        address: cleanAddress,
        defaultPaymentMethod: cleanMethod,
        points: nextPoints,
        registrationCompleted: true,
        termsAgreed: true,
        privacyAgreed: true,
        marketingAgreed: marketing,
        welcomeBonusClaimed: true,
      },
      awardedPoints: WELCOME_SIGNUP_POINTS,
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function createOrderInFirestore(
  user: User,
  order: Omit<FirestoreOrderRecord, 'id' | 'userId' | 'createdAt' | 'earnedPoints'> & { id: string }
): Promise<number> {
  const path = `orders/${order.id}`;
  const ref = doc(db, 'orders', order.id);

  const sanitizedItems = order.items.slice(0, 20).map((item) => {
    const base: Record<string, string | number> = {
      productId: String(item.productId).slice(0, 64),
      name: String(item.name).slice(0, 80),
      image: String(item.image).slice(0, 300),
      unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      quantity: Math.min(99, Math.max(1, Math.round(Number(item.quantity) || 1))),
    };
    if (typeof item.originalUnitPrice === 'number') {
      base.originalUnitPrice = item.originalUnitPrice;
    }
    if (typeof item.discountRate === 'string' && item.discountRate.length > 0) {
      base.discountRate = item.discountRate.slice(0, 32);
    }
    return base;
  });

  const cleanSubtotal = Math.max(0, Math.floor(Number(order.subtotal) || 0));
  const cleanShippingFee = Math.max(0, Number(order.shippingFee) || 0);
  const cleanUsedPoints = Math.min(
    cleanSubtotal + cleanShippingFee,
    Math.max(0, Math.floor(Number(order.usedPoints) || 0))
  );
  const cleanTotal = Math.max(0, cleanSubtotal + cleanShippingFee - cleanUsedPoints);
  const cleanMemo = typeof order.deliveryMemo === 'string' ? order.deliveryMemo.trim().slice(0, 120) : '';
  const earnedPoints = Math.min(100000, Math.floor(cleanSubtotal / 100));

  try {
    const payload: Record<string, unknown> = {
      orderNo: order.orderNo.slice(0, 32),
      userId: user.uid,
      trackingNo: order.trackingNo.slice(0, 32),
      customerName: order.customerName.trim().slice(0, 60),
      customerPhone: order.customerPhone.trim().slice(0, 24),
      customerAddress: order.customerAddress.trim().slice(0, 200),
      paymentMethod: sanitizePaymentMethod(order.paymentMethod),
      deliveryStatus: order.deliveryStatus,
      boostSeconds: Math.min(120, Math.max(0, Number(order.boostSeconds) || 0)),
      items: sanitizedItems,
      subtotal: cleanSubtotal,
      shippingFee: cleanShippingFee,
      total: cleanTotal,
      usedPoints: cleanUsedPoints,
      earnedPoints,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    };
    if (cleanMemo) {
      payload.deliveryMemo = cleanMemo;
    }
    await setDoc(ref, payload);
    return earnedPoints;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function advanceOrderDeliveryInFirestore(
  orderId: string,
  nextBoostSeconds: number,
  nextStatus: DeliveryStatusType
): Promise<void> {
  const path = `orders/${orderId}`;
  const ref = doc(db, 'orders', orderId);
  try {
    await updateDoc(ref, {
      boostSeconds: Math.min(120, Math.max(0, Math.round(nextBoostSeconds))),
      deliveryStatus: nextStatus,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export function subscribeUserOrders(
  userId: string,
  onOrders: (orders: FirestoreOrderRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'orders';
  const q = query(collection(db, path), where('userId', '==', userId));

  return onSnapshot(
    q,
    (snapshot) => {
      const next: FirestoreOrderRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdTs =
          d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
        return {
          id: docSnap.id,
          orderNo: String(d.orderNo || ''),
          userId: String(d.userId || userId),
          trackingNo: String(d.trackingNo || ''),
          createdAt: createdTs,
          boostSeconds: Number(d.boostSeconds || 0),
          deliveryStatus: (d.deliveryStatus || 'paid') as DeliveryStatusType,
          customerName: String(d.customerName || ''),
          customerPhone: String(d.customerPhone || ''),
          customerAddress: String(d.customerAddress || ''),
          paymentMethod: sanitizePaymentMethod(String(d.paymentMethod || '카카오페이')),
          items: Array.isArray(d.items) ? (d.items as OrderItemPayload[]) : [],
          subtotal: Number(d.subtotal || 0),
          shippingFee: Number(d.shippingFee || 0),
          total: Number(d.total || 0),
          usedPoints:
            typeof d.usedPoints === 'number'
              ? Math.max(0, Math.floor(d.usedPoints))
              : undefined,
          earnedPoints:
            typeof d.earnedPoints === 'number'
              ? Math.max(0, Math.floor(d.earnedPoints))
              : undefined,
          deliveryMemo:
            typeof d.deliveryMemo === 'string' && d.deliveryMemo.trim().length > 0
              ? d.deliveryMemo.trim().slice(0, 120)
              : undefined,
        };
      });
      next.sort((a, b) => b.createdAt - a.createdAt);
      onOrders(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

const VALID_REVIEW_CATEGORIES: ReviewCategoryType[] = ['slime', 'wakppu', 'set'];

function sanitizeReviewCategory(value: string): ReviewCategoryType {
  return VALID_REVIEW_CATEGORIES.includes(value as ReviewCategoryType)
    ? (value as ReviewCategoryType)
    : 'slime';
}

export function subscribePublicReviews(
  onReviews: (reviews: FirestoreReviewRecord[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = 'reviews';
  const q = query(collection(db, path), where('isPublic', '==', true));

  return onSnapshot(
    q,
    (snapshot) => {
      const next: FirestoreReviewRecord[] = snapshot.docs.map((docSnap) => {
        const d = docSnap.data();
        const createdTs =
          d.createdAt instanceof Timestamp ? d.createdAt.toMillis() : Date.now();
        const updatedTs =
          d.updatedAt instanceof Timestamp ? d.updatedAt.toMillis() : createdTs;
        return {
          id: docSnap.id,
          userId: String(d.userId || ''),
          author: String(d.author || '말랑상점 고객').slice(0, 40),
          role: String(d.role || '실구매 고객').slice(0, 40),
          productId: String(d.productId || '').slice(0, 64),
          product: String(d.product || '').slice(0, 60),
          category: sanitizeReviewCategory(String(d.category || 'slime')),
          ratingStars: Math.min(5, Math.max(1, Math.round(Number(d.ratingStars) || 5))),
          quote: String(d.quote || '').slice(0, 400),
          isPublic: d.isPublic === true,
          createdAt: createdTs,
          updatedAt: updatedTs,
        };
      });
      next.sort((a, b) => b.createdAt - a.createdAt);
      onReviews(next);
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.LIST, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function createReviewInFirestore(
  user: User,
  payload: {
    author: string;
    role: string;
    productId: string;
    product: string;
    category: ReviewCategoryType;
    ratingStars: number;
    quote: string;
  }
): Promise<string> {
  const randomCode = Math.floor(1000 + Math.random() * 9000);
  const reviewId = `rev-${Date.now()}-${randomCode}`;
  const path = `reviews/${reviewId}`;
  const ref = doc(db, 'reviews', reviewId);

  const cleanAuthor = payload.author.trim().slice(0, 40) || '말랑상점 고객';
  const cleanRole = payload.role.trim().slice(0, 40) || '실구매 고객';
  const cleanProductId = payload.productId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 64) || 'slime-butter';
  const cleanProduct = payload.product.trim().slice(0, 60) || '버터 슬라임';
  const cleanCategory = sanitizeReviewCategory(payload.category);
  const cleanStars = Math.min(5, Math.max(1, Math.round(Number(payload.ratingStars) || 5)));
  const cleanQuote = payload.quote.trim().slice(0, 400);

  try {
    await setDoc(ref, {
      userId: user.uid,
      author: cleanAuthor,
      role: cleanRole,
      productId: cleanProductId,
      product: cleanProduct,
      category: cleanCategory,
      ratingStars: cleanStars,
      quote: cleanQuote,
      isPublic: true,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return reviewId;
  } catch (error) {
    handleFirestoreError(error, OperationType.CREATE, path);
  }
}

export async function updateReviewInFirestore(
  reviewId: string,
  updates: {
    author: string;
    role: string;
    ratingStars: number;
    quote: string;
  }
): Promise<void> {
  const path = `reviews/${reviewId}`;
  const ref = doc(db, 'reviews', reviewId);

  const cleanAuthor = updates.author.trim().slice(0, 40) || '말랑상점 고객';
  const cleanRole = updates.role.trim().slice(0, 40) || '실구매 고객';
  const cleanStars = Math.min(5, Math.max(1, Math.round(Number(updates.ratingStars) || 5)));
  const cleanQuote = updates.quote.trim().slice(0, 400);

  try {
    await updateDoc(ref, {
      author: cleanAuthor,
      role: cleanRole,
      ratingStars: cleanStars,
      quote: cleanQuote,
      updatedAt: serverTimestamp(),
    });
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}

export async function deleteReviewInFirestore(reviewId: string): Promise<void> {
  const path = `reviews/${reviewId}`;
  const ref = doc(db, 'reviews', reviewId);
  try {
    await deleteDoc(ref);
  } catch (error) {
    handleFirestoreError(error, OperationType.DELETE, path);
  }
}

function sanitizeWishlistProductIds(productIds: string[]): string[] {
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const raw of productIds) {
    const id = String(raw || '')
      .replace(/[^a-zA-Z0-9_-]/g, '')
      .slice(0, 64);
    if (id.length > 0 && !seen.has(id)) {
      seen.add(id);
      clean.push(id);
      if (clean.length >= 30) break;
    }
  }
  return clean;
}

export function subscribeUserWishlist(
  userId: string,
  onProductIds: (productIds: string[]) => void,
  onError?: (error: Error) => void
): Unsubscribe {
  const path = `wishlists/${userId}`;
  const ref = doc(db, 'wishlists', userId);
  return onSnapshot(
    ref,
    (docSnap) => {
      if (!docSnap.exists()) {
        onProductIds([]);
        return;
      }
      const data = docSnap.data();
      const rawIds = Array.isArray(data.productIds) ? data.productIds : [];
      onProductIds(sanitizeWishlistProductIds(rawIds.map((v) => String(v))));
    },
    (error) => {
      try {
        handleFirestoreError(error, OperationType.GET, path);
      } catch (wrapped) {
        if (onError && wrapped instanceof Error) {
          onError(wrapped);
        }
      }
    }
  );
}

export async function saveUserWishlistInFirestore(
  user: User,
  productIds: string[]
): Promise<void> {
  const path = `wishlists/${user.uid}`;
  const ref = doc(db, 'wishlists', user.uid);
  const cleanIds = sanitizeWishlistProductIds(productIds);
  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      await updateDoc(ref, {
        productIds: cleanIds,
        updatedAt: serverTimestamp(),
      });
    } else {
      await setDoc(ref, {
        userId: user.uid,
        productIds: cleanIds,
        createdAt: serverTimestamp(),
        updatedAt: serverTimestamp(),
      });
    }
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export interface GuestOrderRecord {
  id: string;
  orderNo: string;
  trackingNo: string;
  createdAt: number;
  boostSeconds: number;
  deliveryStatus: DeliveryStatusType;
  customerName: string;
  customerPhone: string;
  customerAddress: string;
  paymentMethod: PaymentMethodType;
  items: OrderItemPayload[];
  subtotal: number;
  shippingFee: number;
  total: number;
  deliveryMemo?: string;
}

export function normalizeGuestPhone(phone: string): string {
  return phone.replace(/\D/g, '').slice(0, 20);
}

function utf8ToBytes(str: string): Uint8Array<ArrayBuffer> {
  if (typeof TextEncoder !== 'undefined') {
    const encoded = new TextEncoder().encode(str);
    const out = new Uint8Array(new ArrayBuffer(encoded.length));
    out.set(encoded);
    return out;
  }
  const encoded = unescape(encodeURIComponent(str));
  const bytes = new Uint8Array(new ArrayBuffer(encoded.length));
  for (let i = 0; i < encoded.length; i += 1) {
    bytes[i] = encoded.charCodeAt(i);
  }
  return bytes;
}

function sha256FallbackHex(input: string): string {
  const bytes = utf8ToBytes(input);
  const K = [
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5,
    0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3, 0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174,
    0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967,
    0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13, 0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85,
    0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3,
    0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208, 0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ];
  let h0 = 0x6a09e667;
  let h1 = 0xbb67ae85;
  let h2 = 0x3c6ef372;
  let h3 = 0xa54ff53a;
  let h4 = 0x510e527f;
  let h5 = 0x9b05688c;
  let h6 = 0x1f83d9ab;
  let h7 = 0x5be0cd19;

  const bitLen = bytes.length * 8;
  const paddedLen = Math.ceil((bytes.length + 9) / 64) * 64;
  const padded = new Uint8Array(paddedLen);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(paddedLen - 8, Math.floor(bitLen / 0x100000000), false);
  view.setUint32(paddedLen - 4, bitLen >>> 0, false);

  const w = new Uint32Array(64);
  for (let offset = 0; offset < paddedLen; offset += 64) {
    for (let i = 0; i < 16; i += 1) {
      w[i] = view.getUint32(offset + i * 4, false);
    }
    for (let i = 16; i < 64; i += 1) {
      const s0 = ((w[i - 15] >>> 7) | (w[i - 15] << 25)) ^ ((w[i - 15] >>> 18) | (w[i - 15] << 14)) ^ (w[i - 15] >>> 3);
      const s1 = ((w[i - 2] >>> 17) | (w[i - 2] << 15)) ^ ((w[i - 2] >>> 19) | (w[i - 2] << 13)) ^ (w[i - 2] >>> 10);
      w[i] = (w[i - 16] + s0 + w[i - 7] + s1) >>> 0;
    }

    let a = h0;
    let b = h1;
    let c = h2;
    let d = h3;
    let e = h4;
    let f = h5;
    let g = h6;
    let h = h7;

    for (let i = 0; i < 64; i += 1) {
      const S1 = ((e >>> 6) | (e << 26)) ^ ((e >>> 11) | (e << 21)) ^ ((e >>> 25) | (e << 7));
      const ch = (e & f) ^ (~e & g);
      const temp1 = (h + S1 + ch + K[i] + w[i]) >>> 0;
      const S0 = ((a >>> 2) | (a << 30)) ^ ((a >>> 13) | (a << 19)) ^ ((a >>> 22) | (a << 10));
      const maj = (a & b) ^ (a & c) ^ (b & c);
      const temp2 = (S0 + maj) >>> 0;

      h = g;
      g = f;
      f = e;
      e = (d + temp1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (temp1 + temp2) >>> 0;
    }

    h0 = (h0 + a) >>> 0;
    h1 = (h1 + b) >>> 0;
    h2 = (h2 + c) >>> 0;
    h3 = (h3 + d) >>> 0;
    h4 = (h4 + e) >>> 0;
    h5 = (h5 + f) >>> 0;
    h6 = (h6 + g) >>> 0;
    h7 = (h7 + h) >>> 0;
  }

  return [h0, h1, h2, h3, h4, h5, h6, h7]
    .map((n) => n.toString(16).padStart(8, '0'))
    .join('');
}

export async function deriveGuestLookupKey(phone: string, pin4: string): Promise<string> {
  const cleanPhone = normalizeGuestPhone(phone);
  const cleanPin = pin4.replace(/\D/g, '').slice(0, 4);
  if (cleanPhone.length < 4 || cleanPin.length !== 4) {
    throw new Error('연락처와 숫자 4자리를 정확히 입력해 주세요.');
  }
  const raw = `mellowplay-guest-v1:${cleanPhone}:${cleanPin}`;
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle && typeof crypto.subtle.digest === 'function') {
      const encoded = utf8ToBytes(raw);
      const digest = await crypto.subtle.digest('SHA-256', encoded);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback to pure-JS SHA-256 for restricted WebViews or non-secure contexts
  }
  return sha256FallbackHex(raw);
}

function sanitizeGuestOrderEntry(order: GuestOrderRecord): GuestOrderRecord {
  const sanitizedItems: OrderItemPayload[] = order.items.slice(0, 20).map((item) => {
    const clean: OrderItemPayload = {
      productId: String(item.productId).slice(0, 64),
      name: String(item.name).slice(0, 80),
      image: String(item.image || PRODUCT_IMAGES.slimeClear).slice(0, 300),
      unitPrice: Math.max(0, Number(item.unitPrice) || 0),
      quantity: Math.min(99, Math.max(1, Math.round(Number(item.quantity) || 1))),
    };
    if (typeof item.originalUnitPrice === 'number') {
      clean.originalUnitPrice = item.originalUnitPrice;
    }
    if (typeof item.discountRate === 'string' && item.discountRate.length > 0) {
      clean.discountRate = item.discountRate.slice(0, 32);
    }
    return clean;
  });

  const validStatuses: DeliveryStatusType[] = [
    'paid',
    'crafting',
    'packed',
    'shipping',
    'delivered',
  ];
  const safeStatus: DeliveryStatusType = validStatuses.includes(order.deliveryStatus)
    ? order.deliveryStatus
    : 'paid';

  const cleanMemo =
    typeof order.deliveryMemo === 'string' ? order.deliveryMemo.trim().slice(0, 120) : '';

  const sanitized: GuestOrderRecord = {
    id: String(order.id).replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 128),
    orderNo: String(order.orderNo).slice(0, 32),
    trackingNo: String(order.trackingNo).slice(0, 32),
    createdAt: Number(order.createdAt) || Date.now(),
    boostSeconds: Math.min(120, Math.max(0, Math.round(Number(order.boostSeconds) || 0))),
    deliveryStatus: safeStatus,
    customerName: String(order.customerName).trim().slice(0, 60) || '비회원',
    customerPhone: String(order.customerPhone).trim().slice(0, 24),
    customerAddress: String(order.customerAddress).trim().slice(0, 200),
    paymentMethod: sanitizePaymentMethod(String(order.paymentMethod || '카카오페이')),
    items: sanitizedItems,
    subtotal: Math.max(0, Number(order.subtotal) || 0),
    shippingFee: Math.max(0, Number(order.shippingFee) || 0),
    total: Math.max(0, Number(order.total) || 0),
  };
  if (cleanMemo) {
    sanitized.deliveryMemo = cleanMemo;
  }
  return sanitized;
}

function parseGuestOrdersList(rawOrders: unknown): GuestOrderRecord[] {
  if (!Array.isArray(rawOrders)) return [];
  const parsed = rawOrders
    .filter((entry): entry is Record<string, unknown> => Boolean(entry && typeof entry === 'object'))
    .map((entry) =>
      sanitizeGuestOrderEntry({
        id: String(entry.id || ''),
        orderNo: String(entry.orderNo || ''),
        trackingNo: String(entry.trackingNo || ''),
        createdAt: Number(entry.createdAt || Date.now()),
        boostSeconds: Number(entry.boostSeconds || 0),
        deliveryStatus: (entry.deliveryStatus || 'paid') as DeliveryStatusType,
        customerName: String(entry.customerName || ''),
        customerPhone: String(entry.customerPhone || ''),
        customerAddress: String(entry.customerAddress || ''),
        paymentMethod: sanitizePaymentMethod(String(entry.paymentMethod || '카카오페이')),
        items: Array.isArray(entry.items) ? (entry.items as OrderItemPayload[]) : [],
        subtotal: Number(entry.subtotal || 0),
        shippingFee: Number(entry.shippingFee || 0),
        total: Number(entry.total || 0),
        deliveryMemo: typeof entry.deliveryMemo === 'string' ? entry.deliveryMemo : undefined,
      })
    );
  parsed.sort((a, b) => b.createdAt - a.createdAt);
  return parsed;
}

export async function createGuestOrderInFirestore(
  phone: string,
  pin4: string,
  order: GuestOrderRecord
): Promise<{ lookupKey: string; orders: GuestOrderRecord[] }> {
  const lookupKey = await deriveGuestLookupKey(phone, pin4);
  const path = `guestOrders/${lookupKey}`;
  const ref = doc(db, 'guestOrders', lookupKey);
  const cleanOrder = sanitizeGuestOrderEntry(order);

  try {
    const snap = await getDoc(ref);
    if (snap.exists()) {
      const existingOrders = parseGuestOrdersList(snap.data().orders);
      const nextOrders = [cleanOrder, ...existingOrders].slice(0, 20);
      await updateDoc(ref, {
        orders: nextOrders,
        updatedAt: serverTimestamp(),
      });
      return { lookupKey, orders: nextOrders };
    }

    const nextOrders = [cleanOrder];
    await setDoc(ref, {
      lookupKey,
      orders: nextOrders,
      createdAt: serverTimestamp(),
      updatedAt: serverTimestamp(),
    });
    return { lookupKey, orders: nextOrders };
  } catch (error) {
    handleFirestoreError(error, OperationType.WRITE, path);
  }
}

export async function fetchGuestOrdersByLookup(
  phone: string,
  pin4: string
): Promise<{ lookupKey: string; orders: GuestOrderRecord[] }> {
  const lookupKey = await deriveGuestLookupKey(phone, pin4);
  const path = `guestOrders/${lookupKey}`;
  const ref = doc(db, 'guestOrders', lookupKey);

  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) {
      return { lookupKey, orders: [] };
    }
    return {
      lookupKey,
      orders: parseGuestOrdersList(snap.data().orders),
    };
  } catch (error) {
    handleFirestoreError(error, OperationType.GET, path);
  }
}

export async function advanceGuestOrderDeliveryInFirestore(
  lookupKey: string,
  orderId: string,
  nextBoostSeconds: number,
  nextStatus: DeliveryStatusType
): Promise<GuestOrderRecord[]> {
  const path = `guestOrders/${lookupKey}`;
  const ref = doc(db, 'guestOrders', lookupKey);
  try {
    const snap = await getDoc(ref);
    if (!snap.exists()) return [];
    const existingOrders = parseGuestOrdersList(snap.data().orders);
    const nextOrders = existingOrders.map((o) =>
      o.id === orderId
        ? sanitizeGuestOrderEntry({
            ...o,
            boostSeconds: Math.min(120, Math.max(0, Math.round(nextBoostSeconds))),
            deliveryStatus: nextStatus,
          })
        : o
    );
    await updateDoc(ref, {
      orders: nextOrders,
      updatedAt: serverTimestamp(),
    });
    return nextOrders;
  } catch (error) {
    handleFirestoreError(error, OperationType.UPDATE, path);
  }
}
