CREATE TABLE "calendar_reminders_sent" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "calendar_reminders_sent_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"calendar_id" text NOT NULL,
	"event_id" text NOT NULL,
	"rule_key" text NOT NULL,
	"occurrence" text NOT NULL,
	"kind" text NOT NULL,
	"title" text,
	"due_at" timestamp with time zone NOT NULL,
	"claimed_at" timestamp with time zone DEFAULT now() NOT NULL,
	"channel_id" text,
	"message_id" text,
	"outcome" text NOT NULL,
	"detail" text
);
--> statement-breakpoint
CREATE UNIQUE INDEX "calendar_reminders_sent_once" ON "calendar_reminders_sent" USING btree ("calendar_id","event_id","rule_key","occurrence");--> statement-breakpoint
CREATE INDEX "calendar_reminders_sent_claimed" ON "calendar_reminders_sent" USING btree ("claimed_at");