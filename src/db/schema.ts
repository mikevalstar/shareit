import { sql } from "drizzle-orm";
import {
  uniqueIndex,
  index,
  integer,
  primaryKey,
  real,
  sqliteTable,
  text,
} from "drizzle-orm/sqlite-core";

const ts = () =>
  integer("created_at", { mode: "timestamp" })
    .notNull()
    .default(sql`(unixepoch())`);

export const shortlinks = sqliteTable("shortlinks", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  target: text("target").notNull(),
  title: text("title"),
  pageTitle: text("page_title"),
  description: text("description"),
  image: text("image"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  createdAt: ts(),
});

export const files = sqliteTable("files", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  filename: text("filename").notNull(),
  description: text("description"),
  mime: text("mime").notNull(),
  size: integer("size").notNull(),
  storagePath: text("storage_path").notNull(),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  createdAt: ts(),
});

export const sites = sqliteTable(
  "sites",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    filename: text("filename").notNull(),
    size: integer("size").notNull(),
    fileCount: integer("file_count").notNull(),
    deploymentId: text("deployment_id"),
    expiresAt: integer("expires_at", { mode: "timestamp" }),
    createdAt: ts(),
  },
  (t) => ({ expiry: index("sites_expires_idx").on(t.expiresAt) }),
);

export const snippets = sqliteTable("snippets", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title"),
  description: text("description"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  createdAt: ts(),
});

export const snippetFiles = sqliteTable(
  "snippet_files",
  {
    id: text("id").primaryKey(),
    snippetId: text("snippet_id")
      .notNull()
      .references(() => snippets.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    language: text("language"),
    content: text("content").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => ({ snippetIdx: index("snippet_files_snippet_idx").on(t.snippetId) }),
);

export const inbox = sqliteTable(
  "inbox",
  {
    id: text("id").primaryKey(),
    filename: text("filename").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    storagePath: text("storage_path").notNull(),
    note: text("note"),
    ip: text("ip"),
    userAgent: text("user_agent"),
    readAt: integer("read_at", { mode: "timestamp" }),
    createdAt: ts(),
  },
  (t) => ({ createdIdx: index("inbox_created_idx").on(t.createdAt) }),
);

export const plans = sqliteTable(
  "plans",
  {
    id: text("id").primaryKey(),
    slug: text("slug").notNull().unique(),
    title: text("title").notNull(),
    passwordHash: text("password_hash"),
    dataSecret: text("data_secret"),
    dynamic: integer("dynamic", { mode: "boolean" }).notNull().default(false),
    size: integer("size").notNull(),
    storagePath: text("storage_path").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    createdAt: ts(),
  },
  (t) => ({ createdIdx: index("plans_created_idx").on(t.createdAt) }),
);

/* A dynamic plan's claude.use("db") documents. `collection` is the path minus its last segment. */
export const planDocs = sqliteTable(
  "plan_docs",
  {
    planId: text("plan_id")
      .notNull()
      .references(() => plans.id, { onDelete: "cascade" }),
    path: text("path").notNull(),
    collection: text("collection").notNull(),
    data: text("data").notNull(),
    size: integer("size").notNull(),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.planId, t.path] }),
    collectionIdx: index("plan_docs_collection_idx").on(t.planId, t.collection),
  }),
);

/* closesAt doubles as the manual close: closing now sets it to the current time. */
export const polls = sqliteTable("polls", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  multi: integer("multi", { mode: "boolean" }).notNull().default(false),
  closesAt: integer("closes_at", { mode: "timestamp" }),
  createdAt: ts(),
});

export const pollOptions = sqliteTable(
  "poll_options",
  {
    id: text("id").primaryKey(),
    pollId: text("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    content: text("content").notNull(),
    position: integer("position").notNull().default(0),
  },
  (t) => ({ pollIdx: index("poll_options_poll_idx").on(t.pollId) }),
);

/* One row per browser that has voted; the id is the shareit_voter cookie value. */
export const voters = sqliteTable("voters", {
  id: text("id").primaryKey(),
  name: text("name").notNull(),
  createdAt: ts(),
});

export const pollVotes = sqliteTable(
  "poll_votes",
  {
    pollId: text("poll_id")
      .notNull()
      .references(() => polls.id, { onDelete: "cascade" }),
    optionId: text("option_id")
      .notNull()
      .references(() => pollOptions.id, { onDelete: "cascade" }),
    voterId: text("voter_id")
      .notNull()
      .references(() => voters.id, { onDelete: "cascade" }),
    createdAt: ts(),
  },
  (t) => ({
    pk: primaryKey({ columns: [t.optionId, t.voterId] }),
    pollVoterIdx: index("poll_votes_poll_voter_idx").on(t.pollId, t.voterId),
  }),
);

export const albums = sqliteTable("albums", {
  id: text("id").primaryKey(),
  slug: text("slug").notNull().unique(),
  title: text("title").notNull(),
  description: text("description"),
  expiresAt: integer("expires_at", { mode: "timestamp" }),
  createdAt: ts(),
});

/* The subset of EXIF the photo page shows. `taken` is the camera's wall-clock time
   ("2026-10-17T10:11:36"), kept as-is so it displays in the photographer's zone. */
export type PhotoExif = {
  make?: string;
  model?: string;
  lens?: string;
  focalLength?: number;
  focalLength35?: number;
  fNumber?: number;
  exposureTime?: number;
  iso?: number;
  exposureBias?: number;
  taken?: string;
  offset?: string;
  gps?: { lat: number; lon: number; alt?: number };
};

/* position stays null until the owner reorders by hand; nulls sort after it by capture time. */
export const photos = sqliteTable(
  "photos",
  {
    id: text("id").primaryKey(),
    albumId: text("album_id")
      .notNull()
      .references(() => albums.id, { onDelete: "cascade" }),
    filename: text("filename").notNull(),
    ext: text("ext").notNull(),
    mime: text("mime").notNull(),
    size: integer("size").notNull(),
    width: integer("width").notNull(),
    height: integer("height").notNull(),
    takenAt: integer("taken_at", { mode: "timestamp" }),
    exif: text("exif", { mode: "json" }).$type<PhotoExif>().notNull(),
    position: integer("position"),
    createdAt: ts(),
  },
  (t) => ({ albumIdx: index("photos_album_idx").on(t.albumId) }),
);

export const settings = sqliteTable("settings", {
  key: text("key").primaryKey(),
  value: text("value").notNull(),
});

export const events = sqliteTable(
  "events",
  {
    id: integer("id").primaryKey({ autoIncrement: true }),
    kind: text("kind", {
      enum: ["shortlink", "file", "snippet", "plan", "poll", "album", "photo", "site"],
    }).notNull(),
    resourceId: text("resource_id").notNull(),
    action: text("action").notNull(),
    ip: text("ip"),
    userAgent: text("user_agent"),
    referer: text("referer"),
    country: text("country"),
    region: text("region"),
    city: text("city"),
    lat: real("lat"),
    lon: real("lon"),
    createdAt: ts(),
  },
  (t) => ({
    resourceIdx: index("events_resource_idx").on(t.kind, t.resourceId),
    createdIdx: index("events_created_idx").on(t.createdAt),
  }),
);

export const sessions = sqliteTable("sessions", {
  id: text("id").primaryKey(),
  expiresAt: integer("expires_at", { mode: "timestamp" }).notNull(),
  createdAt: ts(),
});

export const tagGroups = sqliteTable("tag_groups", {
  icon: text("icon"),
  id: integer("id").primaryKey({ autoIncrement: true }),
  name: text("name").notNull().unique(),
  color: text("color").notNull(),
  position: integer("position").notNull(),
});

export const tags = sqliteTable("tags", {
  icon: text("icon"),
  groupId: integer("group_id").references(() => tagGroups.id, { onDelete: "set null" }),
  favorite: integer("favorite", { mode: "boolean" }).notNull().default(false),
  name: text("name").primaryKey(),
});

export const resourceTags = sqliteTable(
  "resource_tags",
  {
    kind: text("kind").notNull(),
    resource: text("resource").notNull(),
    tag: text("tag")
      .notNull()
      .references(() => tags.name, { onUpdate: "cascade", onDelete: "cascade" }),
    source: text("source", { enum: ["manual", "agent", "auto", "dismissed"] }).notNull(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.resource, t.tag] }), index("tag_lookup").on(t.tag)],
);

export const tagJobs = sqliteTable(
  "tag_jobs",
  {
    kind: text("kind").notNull(),
    resource: text("resource").notNull(),
    status: text("status").notNull().default("pending"),
    createdAt: ts(),
  },
  (t) => [primaryKey({ columns: [t.kind, t.resource] })],
);

// Materialized metadata for the FTS5 index. Migration 0016 owns its view and triggers.
export const searchItems = sqliteTable(
  "search_items",
  {
    id: integer("id").primaryKey(),
    kind: text("kind", {
      enum: ["links", "files", "sites", "snippets", "plans", "polls", "albums"],
    }).notNull(),
    resource: text("resource").notNull(),
    slug: text("slug").notNull(),
    label: text("label").notNull(),
    tags: text("tags").notNull(),
    description: text("description"),
    details: text("details"),
    dated: integer("dated").notNull(),
    expiresAt: integer("expires_at"),
  },
  (t) => [
    uniqueIndex("search_resource").on(t.kind, t.resource),
    index("search_recent").on(t.dated, t.id),
    index("search_kind_recent").on(t.kind, t.dated, t.id),
  ],
);

// Legacy videos are files without a job. New shares keep the same file ID and
// slug while the private original is staged, processed and removed.
export const videoJobs = sqliteTable(
  "video_jobs",
  {
    id: text("id")
      .primaryKey()
      .references(() => files.id, { onDelete: "cascade" }),
    state: text("state", {
      enum: ["queued", "transcoding", "publishing", "ready", "failed", "abandoned"],
    })
      .notNull()
      .default("queued"),
    progress: integer("progress").notNull().default(0),
    eta: integer("eta"),
    error: text("error"),
    updatedAt: integer("updated_at", { mode: "timestamp" })
      .notNull()
      .default(sql`(unixepoch())`),
    createdAt: ts(),
  },
  (t) => ({ queue: index("video_queue_idx").on(t.state, t.createdAt) }),
);
