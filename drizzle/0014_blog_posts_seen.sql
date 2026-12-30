CREATE TABLE "blog_feeds_read" (
	"feed_id" text PRIMARY KEY NOT NULL,
	"url" text NOT NULL,
	"first_read_at" timestamp with time zone NOT NULL,
	"last_read_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
CREATE TABLE "blog_posts_seen" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "blog_posts_seen_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"feed_id" text NOT NULL,
	"post_key" text NOT NULL,
	"blog_name" text NOT NULL,
	"title" text NOT NULL,
	"link" text,
	"first_seen_at" timestamp with time zone NOT NULL,
	"last_seen_at" timestamp with time zone NOT NULL,
	"channel_id" text,
	"message_id" text,
	"outcome" text NOT NULL,
	"detail" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "blog_posts_seen_once" ON "blog_posts_seen" USING btree ("feed_id","post_key");