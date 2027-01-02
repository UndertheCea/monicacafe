// GraphQL documents for the seller dashboard (all require a signed-in user).
import type { BrewMethod, GrindOption, RoastLevel } from "../api";
import { typed } from "../graphql";
import { DASH_COFFEES_PAGE } from "./coffeePages";
import type { VariantUpdateInput } from "./variantSave";

export interface DashboardVariant {
  id: string;
  grind: GrindOption;
  weightG: number;
  priceTwd: number;
  stock: number;
  /** Buyable now: on sale AND stock > 0. */
  isAvailable: boolean;
  /** The seller's on-sale switch alone, whatever the stock (#318): the row's checkbox. */
  onSale: boolean;
}

export interface DashboardCoffee {
  id: string;
  name: string;
  isPublished: boolean;
  /** An admin took it down (#282): it can't be published, duplicated or deleted until restored. */
  takenDown: boolean;
  commentCount: number;
  saveCount: number;
  createdAt: string;
  /** Only the first (the cover) is shown, as the row thumbnail. */
  imageUrls: string[];
  variants: DashboardVariant[];
}

export interface DashboardShop {
  id: string;
  slug: string;
  name: string;
  city: string;
  description: string;
  followerCount: number;
  /** An admin took the shop off the site (#224); the dashboard shows a notice. */
  suspended: boolean;
  coffees: { total: number; nodes: DashboardCoffee[] };
}

const VARIANT_FIELDS = `id grind weightG priceTwd stock isAvailable onSale`;

const DASHBOARD_COFFEE_FIELDS = `id name isPublished takenDown commentCount saveCount createdAt imageUrls variants { ${VARIANT_FIELDS} }`;

/** The signed-in seller's shop with its first page of coffees, drafts included (owner-only). */
export const MY_SHOP = typed<{ me: { id: string; shop: DashboardShop | null } | null }>(/* GraphQL */ `
  query MyShop {
    me {
      id
      shop {
        id slug name city description followerCount suspended
        coffees(limit: ${DASH_COFFEES_PAGE}) { total nodes { ${DASHBOARD_COFFEE_FIELDS} } }
      }
    }
  }
`);

/** A later page of the seller's coffees ("load more" on the dashboard). */
export const MY_SHOP_COFFEES = typed<
  { me: { id: string; shop: { id: string; coffees: DashboardShop["coffees"] } | null } | null },
  { offset: number }
>(/* GraphQL */ `
  query MyShopCoffees($offset: Int!) {
    me {
      id
      shop { id coffees(limit: ${DASH_COFFEES_PAGE}, offset: $offset) { total nodes { ${DASHBOARD_COFFEE_FIELDS} } } }
    }
  }
`);

export const CREATE_SHOP = typed<
  { createShop: { id: string; slug: string } },
  { input: { slug: string; name: string; description: string; city: string } }
>(/* GraphQL */ `
  mutation CreateShop($input: CreateShopInput!) {
    createShop(input: $input) { id slug }
  }
`);

export const PUBLISH_COFFEE = typed<{ publishCoffee: { id: string; isPublished: boolean } }, { id: string }>(
  /* GraphQL */ `
    mutation PublishCoffee($id: ID!) { publishCoffee(id: $id) { id isPublished } }
  `,
);

export const UNPUBLISH_COFFEE = typed<{ unpublishCoffee: { id: string; isPublished: boolean } }, { id: string }>(
  /* GraphQL */ `
    mutation UnpublishCoffee($id: ID!) { unpublishCoffee(id: $id) { id isPublished } }
  `,
);

/**
 * Sets the shop's lineup: every coffee id (drafts included) in the order
 * buyers should see them on the shop page (#161).
 */
export const REORDER_SHOP_COFFEES = typed<{ reorderShopCoffees: { id: string } }, { shopId: string; coffeeIds: string[] }>(
  /* GraphQL */ `
    mutation ReorderShopCoffees($shopId: ID!, $coffeeIds: [ID!]!) {
      reorderShopCoffees(shopId: $shopId, coffeeIds: $coffeeIds) { id }
    }
  `,
);

// ── Coffee editor ────────────────────────────────────────────────────────────

export interface VariantInput {
  grind: GrindOption;
  weightG: number;
  priceTwd: number;
  stock: number;
}

export const CREATE_COFFEE = typed<
  { createCoffee: { id: string } },
  {
    input: {
      name: string;
      description: string;
      originCountryId: string;
      varietyId: string | null;
      processingMethodId: string;
      roastLevel: RoastLevel | null;
      flavorNotes: string[];
      producer: string;
      region: string;
      altitudeMinM: number | null;
      altitudeMaxM: number | null;
      brewMethod: BrewMethod | null;
      harvestYear: number | null;
      variants: VariantInput[];
    };
  }
>(/* GraphQL */ `
  mutation CreateCoffee($input: CreateCoffeeInput!) {
    createCoffee(input: $input) { id }
  }
`);

export interface EditableCoffee {
  id: string;
  name: string;
  description: string;
  originCountry: { id: string };
  processingMethod: { id: string };
  variety: { id: string } | null;
  roastLevel: RoastLevel | null;
  flavorNotes: string[];
  producer: string;
  region: string;
  altitudeMinM: number | null;
  altitudeMaxM: number | null;
  brewMethod: BrewMethod | null;
  harvestYear: number | null;
  imageUrls: string[];
  isPublished: boolean;
  shop: { id: string; suspended: boolean };
  variants: DashboardVariant[];
}

const EDITABLE_COFFEE_FIELDS = `id name description originCountry { id } processingMethod { id } variety { id }
  roastLevel flavorNotes producer region altitudeMinM altitudeMaxM brewMethod harvestYear
  imageUrls isPublished shop { id suspended }`;

export const EDIT_COFFEE = typed<{ coffee: EditableCoffee | null }, { id: string }>(/* GraphQL */ `
  query EditCoffee($id: ID!) {
    coffee(id: $id) { ${EDITABLE_COFFEE_FIELDS} variants { ${VARIANT_FIELDS} } }
  }
`);

export interface UpdateCoffeeInput {
  name?: string;
  description?: string;
  originCountryId?: string;
  processingMethodId?: string;
  /** Variety, producer, region and altitude can be changed, not removed (#176). */
  varietyId?: string;
  /** clearRoastLevel removes it; the two can't be combined. */
  roastLevel?: string;
  clearRoastLevel?: boolean;
  flavorNotes?: string[];
  /** 1–100 characters. */
  producer?: string;
  region?: string;
  /** Set together (an omitted max = one height). */
  altitudeMinM?: number;
  altitudeMaxM?: number;
  /** clearBrewMethod removes it; the two can't be combined. */
  brewMethod?: string;
  clearBrewMethod?: boolean;
  /** clearHarvestYear removes it; the two can't be combined. */
  harvestYear?: number;
  clearHarvestYear?: boolean;
  /** Replaces the gallery (order kept; first is the cover). */
  imageUrls?: string[];
  /** The gallery this tab loaded; a different stored one is CONFLICT on imageUrls (#1098). */
  expectedImageUrls?: string[];
}

/** Just the coffee's photos, to reload the gallery after a CONFLICT (#1098). */
export const COFFEE_IMAGES = typed<{ coffee: { id: string; imageUrls: string[] } | null }, { id: string }>(/* GraphQL */ `
  query CoffeeImages($id: ID!) {
    coffee(id: $id) { id imageUrls }
  }
`);

export const UPDATE_COFFEE = typed<
  { updateCoffee: Omit<EditableCoffee, "variants"> },
  { id: string; input: UpdateCoffeeInput }
>(/* GraphQL */ `
  mutation UpdateCoffee($id: ID!, $input: UpdateCoffeeInput!) {
    updateCoffee(id: $id, input: $input) { ${EDITABLE_COFFEE_FIELDS} }
  }
`);

export const ADD_VARIANT = typed<{ addVariant: DashboardVariant }, { coffeeId: string; input: VariantInput }>(
  /* GraphQL */ `
    mutation AddVariant($coffeeId: ID!, $input: VariantInput!) {
      addVariant(coffeeId: $coffeeId, input: $input) { ${VARIANT_FIELDS} }
    }
  `,
);

export const UPDATE_VARIANT = typed<
  { updateVariant: DashboardVariant },
  { id: string; input: VariantUpdateInput }
>(/* GraphQL */ `
  mutation UpdateVariant($id: ID!, $input: UpdateVariantInput!) {
    updateVariant(id: $id, input: $input) { ${VARIANT_FIELDS} }
  }
`);

export const DELETE_VARIANT = typed<{ deleteVariant: boolean }, { id: string }>(/* GraphQL */ `
  mutation DeleteVariant($id: ID!) { deleteVariant(id: $id) }
`);

// ── Shop profile ─────────────────────────────────────────────────────────────

export interface EditableShop {
  id: string;
  slug: string;
  name: string;
  description: string;
  city: string;
  lat: number | null;
  lng: number | null;
  logoUrl: string | null;
  bannerUrl: string | null;
}

const EDITABLE_SHOP_FIELDS = `id slug name description city lat lng logoUrl bannerUrl`;

export const MY_SHOP_PROFILE = typed<{ me: { id: string; shop: EditableShop | null } | null }>(/* GraphQL */ `
  query MyShopProfile { me { id shop { ${EDITABLE_SHOP_FIELDS} } } }
`);

export interface UpdateShopInput {
  name?: string;
  description?: string;
  city?: string;
  lat?: number;
  lng?: number;
  logoUrl?: string;
  bannerUrl?: string;
}

export const UPDATE_SHOP = typed<{ updateShop: EditableShop }, { id: string; input: UpdateShopInput }>(/* GraphQL */ `
  mutation UpdateShop($id: ID!, $input: UpdateShopInput!) {
    updateShop(id: $id, input: $input) { ${EDITABLE_SHOP_FIELDS} }
  }
`);

// ── Image uploads ────────────────────────────────────────────────────────────

export type ImageKind = "SHOP_LOGO" | "SHOP_BANNER" | "COFFEE_PHOTO";

export interface ImageUpload {
  uploadUrl: string;
  publicUrl: string;
  headers: { name: string; value: string }[];
  /** The 640 px WebP (or JPEG, #725) thumbnail's upload, when thumbnailByteSize was sent (#235). */
  thumbnail?: { uploadUrl: string; publicUrl: string; headers: { name: string; value: string }[] } | null;
  /** The ~1280 px WebP's upload, when midByteSize was sent (#698). */
  mid?: { uploadUrl: string; publicUrl: string; headers: { name: string; value: string }[] } | null;
}

export const CREATE_IMAGE_UPLOAD = typed<
  { createImageUpload: ImageUpload },
  { input: { kind: ImageKind; targetId: string; contentType: string; byteSize: number; thumbnailByteSize?: number; midByteSize?: number; derivativeContentType?: string } }
>(/* GraphQL */ `
  mutation CreateImageUpload($input: ImageUploadInput!) {
    createImageUpload(input: $input) {
      uploadUrl publicUrl headers { name value }
      thumbnail { uploadUrl publicUrl headers { name value } }
      mid { uploadUrl publicUrl headers { name value } }
    }
  }
`);

/** Drafts only; the API answers CONFLICT for a published coffee. */
export const DELETE_COFFEE = typed<{ deleteCoffee: boolean }, { id: string }>(/* GraphQL */ `
  mutation DeleteCoffee($id: ID!) { deleteCoffee(id: $id) }
`);

/** Copies a coffee into a new draft (no photos, no comments). */
export const DUPLICATE_COFFEE = typed<{ duplicateCoffee: { id: string } }, { id: string; name?: string }>(/* GraphQL */ `
  mutation DuplicateCoffee($id: ID!, $name: String) { duplicateCoffee(id: $id, name: $name) { id } }
`);

/** A comment in a cross-coffee list (dashboard "Recent comments", /account "My comments"). */
export interface ListedComment {
  id: string;
  body: string;
  createdAt: string;
  editedAt: string | null;
  /** The author owns the coffee's shop. */
  fromShop: boolean;
  user: { id: string; displayName: string };
  /** null when the API hides the coffee from this viewer (someone else's draft). */
  coffee: { id: string; name: string; isPublished: boolean; shop: { id: string; suspended: boolean } } | null;
}

export type CommentPage = { total: number; nodes: ListedComment[] };

export const LISTED_COMMENT_FIELDS = `id body createdAt editedAt fromShop user { id displayName } coffee { id name isPublished shop { id suspended } }`;

/** A page of comments across the signed-in seller's coffees, newest first (owner-only). */
export const MY_SHOP_COMMENTS = typed<
  { me: { id: string; shop: { id: string; recentComments: CommentPage } | null } | null },
  { limit: number; offset: number }
>(/* GraphQL */ `
  query MyShopComments($limit: Int!, $offset: Int!) {
    me { id shop { id recentComments(limit: $limit, offset: $offset) { total nodes { ${LISTED_COMMENT_FIELDS} } } } }
  }
`);

/** A page of the signed-in user's own comments, newest first (/account). */
export const MY_COMMENTS = typed<{ me: { id: string; comments: CommentPage } | null }, { limit: number; offset: number }>(
  /* GraphQL */ `
    query MyComments($limit: Int!, $offset: Int!) {
      me { id comments(limit: $limit, offset: $offset) { total nodes { ${LISTED_COMMENT_FIELDS} } } }
    }
  `,
);
