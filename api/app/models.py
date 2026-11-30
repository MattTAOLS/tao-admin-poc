"""SQLAlchemy models for db/migrations/001_init.sql (+ 002). Column names match the SQL exactly so the same
models run against PostgreSQL (compose) and SQLite (tests)."""
import uuid, datetime as dt
from sqlalchemy import String, Text, Integer, Float, Numeric, Boolean, Date, DateTime, ForeignKey, JSON, Uuid, UniqueConstraint, Index, text, func
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column

Json = JSON(none_as_null=True).with_variant(JSONB(none_as_null=True), "postgresql")
# SQLite stores the same dashed text PostgreSQL prints, so raw SQL (worker/validate) can match ids the API returns.
Id = Uuid(as_uuid=False).with_variant(String(36), "sqlite")
ACTIVE_UPLOAD = "status not in ('rejected', 'extraction_failed', 'published')"      # 006


def utcnow():
    return dt.datetime.now(dt.timezone.utc)


def new_id():
    return str(uuid.uuid4())


def money(p=18, s=2):
    return Numeric(p, s, asdecimal=False)


class Base(DeclarativeBase):
    pass


class Partner(Base):
    __tablename__ = "partner"
    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="active")


class Program(Base):
    __tablename__ = "program"
    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    partner_slug: Mapped[str] = mapped_column(Text, ForeignKey("partner.slug"))
    currency: Mapped[str] = mapped_column(Text, default="CAD")
    limit: Mapped[float] = mapped_column("limit", money())
    warehouse_limit: Mapped[float | None] = mapped_column(money(), nullable=True)


class ProgramPartner(Base):
    """004: the partners who see a program (program.partner_slug stays as the first one)."""
    __tablename__ = "program_partner"
    program_slug: Mapped[str] = mapped_column(Text, ForeignKey("program.slug", ondelete="CASCADE"), primary_key=True)
    partner_slug: Mapped[str] = mapped_column(Text, ForeignKey("partner.slug"), primary_key=True)


class Deal(Base):
    __tablename__ = "deal"
    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    program_slug: Mapped[str] = mapped_column(Text, ForeignKey("program.slug"))
    servicer: Mapped[str] = mapped_column(Text)
    template_id: Mapped[str] = mapped_column(Text)
    company_slug: Mapped[str | None] = mapped_column(Text, ForeignKey("company.slug"), nullable=True)      # 012


class CovenantDefinition(Base):
    __tablename__ = "covenant_definition"
    # 007: superseded rows are kept for history; every read takes the current ones (superseded_at is null).
    __table_args__ = (Index("covenant_definition_current", "deal_slug", "legal_ref", "effective_from",
                            sqlite_where=text("superseded_at is null"), postgresql_where=text("superseded_at is null")),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    deal_slug: Mapped[str] = mapped_column(Text, ForeignKey("deal.slug"))
    legal_ref: Mapped[str] = mapped_column(Text)
    description: Mapped[str] = mapped_column(Text)
    kind: Mapped[str] = mapped_column(Text)
    threshold: Mapped[float | None] = mapped_column(Numeric(20, 6, asdecimal=False), nullable=True)   # 003
    threshold_rule: Mapped[dict | None] = mapped_column(Json, nullable=True)
    watch_buffer_pct: Mapped[float] = mapped_column(Numeric(6, 4, asdecimal=False), default=0.1)
    effective_from: Mapped[dt.date] = mapped_column(Date)
    unit: Mapped[str | None] = mapped_column(Text, nullable=True)            # 004: fraction | ratio | currency
    source: Mapped[str | None] = mapped_column(Text, nullable=True)
    superseded_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)   # 007
    # 009: seed rows may be superseded by a later seed run, ui rows never (risk R11); a correction points at the row it replaced
    origin: Mapped[str] = mapped_column(Text, default="seed", server_default=text("'seed'"))
    supersedes_id: Mapped[str | None] = mapped_column(Id, ForeignKey("covenant_definition.id"), nullable=True)
    changed_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    change_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    changed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)      # null for seed rows


class SetrepUpload(Base):
    __tablename__ = "setrep_upload"
    # 002: one active (not rejected / failed) upload per deal and period; rejected ones may repeat.
    __table_args__ = (Index("setrep_upload_active_period", "deal_slug", "collection_period", unique=True,
                            sqlite_where=text(ACTIVE_UPLOAD), postgresql_where=text(ACTIVE_UPLOAD)),
                      Index("ix_setrep_upload_status", "status"))
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    deal_slug: Mapped[str] = mapped_column(Text, ForeignKey("deal.slug"))
    collection_period: Mapped[str] = mapped_column(Text)
    reporting_period: Mapped[str | None] = mapped_column(Text, nullable=True)
    file_name: Mapped[str] = mapped_column(Text)
    file_path: Mapped[str] = mapped_column(Text)
    page_count: Mapped[int | None] = mapped_column(Integer, nullable=True)
    uploaded_by: Mapped[str] = mapped_column(Text)
    uploaded_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    status: Mapped[str] = mapped_column(Text, default="received")
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    replaces_upload_id: Mapped[str | None] = mapped_column(Id, ForeignKey("setrep_upload.id"), nullable=True)   # 006
    uploaded_by_user_id: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)      # 010
    # 016: Save (On hold) is a marker on a needs_review upload, not a status; the draft keeps the publish pop-up's entries
    held_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    held_by: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)
    held_by_label: Mapped[str | None] = mapped_column(Text, nullable=True)                                      # role-only mode has no user id
    hold_note: Mapped[str | None] = mapped_column(Text, nullable=True)
    draft_note_to_partners: Mapped[str | None] = mapped_column(Text, nullable=True)
    draft_notify: Mapped[dict | None] = mapped_column(Json, nullable=True)                                      # {"add": [user ids], "remove": [user ids]}


class Extraction(Base):
    __tablename__ = "extraction"
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    pass_: Mapped[int] = mapped_column("pass", Integer)
    meta: Mapped[dict] = mapped_column(Json)
    deal: Mapped[dict] = mapped_column(Json)
    sources: Mapped[dict] = mapped_column(Json)
    confidence: Mapped[float | None] = mapped_column(Numeric(5, 4, asdecimal=False), nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class Finding(Base):
    __tablename__ = "finding"
    __table_args__ = (Index("ix_finding_extraction", "extraction_id"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    extraction_id: Mapped[str] = mapped_column(Id, ForeignKey("extraction.id"))
    rule_id: Mapped[str] = mapped_column(Text)
    layer: Mapped[str] = mapped_column(Text)
    severity: Mapped[str] = mapped_column(Text)
    message: Mapped[str] = mapped_column(Text)
    fields: Mapped[list | None] = mapped_column(Json, nullable=True)
    targets: Mapped[list | None] = mapped_column(Json, nullable=True)        # 005: pointers use_ours / use_report write to
    our_value: Mapped[object | None] = mapped_column(Json, nullable=True)
    report_value: Mapped[object | None] = mapped_column(Json, nullable=True)
    difference: Mapped[float | None] = mapped_column(Numeric(asdecimal=False), nullable=True)
    tolerance: Mapped[float | None] = mapped_column(Numeric(asdecimal=False), nullable=True)
    unit: Mapped[str | None] = mapped_column(Text, nullable=True)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    context: Mapped[dict | None] = mapped_column(Json, nullable=True)
    status: Mapped[str] = mapped_column(Text, default="open")
    resolution: Mapped[dict | None] = mapped_column(Json, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class ReviewAction(Base):
    __tablename__ = "review_action"
    __table_args__ = (Index("review_action_at", "at"), Index("review_action_actor_user", "actor_user_id"))      # 008, 010
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str | None] = mapped_column(Id, ForeignKey("setrep_upload.id"), nullable=True)
    finding_id: Mapped[str | None] = mapped_column(Id, ForeignKey("finding.id"), nullable=True)
    actor_role: Mapped[str] = mapped_column(Text)
    actor_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    action: Mapped[str] = mapped_column(Text)
    reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    detail: Mapped[dict | None] = mapped_column(Json, nullable=True)
    at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    actor_user_id: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)            # 010


class Publication(Base):
    __tablename__ = "publication"
    __table_args__ = (UniqueConstraint("deal_slug", "collection_period"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    deal_slug: Mapped[str] = mapped_column(Text, ForeignKey("deal.slug"))
    collection_period: Mapped[str] = mapped_column(Text)
    published_by: Mapped[str] = mapped_column(Text)
    published_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    deal: Mapped[dict] = mapped_column(Json)
    rollup_version: Mapped[int] = mapped_column(Integer, default=1)
    version: Mapped[int] = mapped_column(Integer, default=1, server_default=text("1"))                  # 009
    correction_id: Mapped[str | None] = mapped_column(Id, nullable=True)
    version_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    note_to_partners: Mapped[str | None] = mapped_column(Text, nullable=True)                        # 010: the approve note


class PublicationVersion(Base):
    """009: an earlier version of a publication, copied here before the publication is overwritten."""
    __tablename__ = "publication_version"
    __table_args__ = (UniqueConstraint("publication_id", "version"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    publication_id: Mapped[str] = mapped_column(Id, ForeignKey("publication.id"))
    version: Mapped[int] = mapped_column(Integer)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    deal: Mapped[dict] = mapped_column(Json)
    published_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True))
    published_by: Mapped[str] = mapped_column(Text)
    correction_id: Mapped[str | None] = mapped_column(Id, nullable=True)
    version_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    note_to_partners: Mapped[str | None] = mapped_column(Text, nullable=True)                        # 010
    archived_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


PENDING = "status = 'needs_review'"


class Correction(Base):
    """009: a change to a published report without a new PDF. `deal` is the corrected deal object."""
    __tablename__ = "correction"
    __table_args__ = (Index("correction_status", "status"),
                      Index("correction_one_pending", "upload_id", unique=True, sqlite_where=text(PENDING), postgresql_where=text(PENDING)))
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    publication_id: Mapped[str] = mapped_column(Id, ForeignKey("publication.id"))
    status: Mapped[str] = mapped_column(Text)
    version: Mapped[int] = mapped_column(Integer)
    reason: Mapped[str] = mapped_column(Text)
    note_to_partners: Mapped[str | None] = mapped_column(Text, nullable=True)
    deal: Mapped[dict] = mapped_column(Json)
    findings: Mapped[list | None] = mapped_column(Json, nullable=True)
    finding_counts: Mapped[dict | None] = mapped_column(Json, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    created_by: Mapped[str] = mapped_column(Text)
    decided_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    decided_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    reject_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class ValueEdit(Base):
    """009: one TAO Admin change to an extracted number. Review edits have no correction_id; a correction's edits do."""
    __tablename__ = "value_edit"
    __table_args__ = (Index("value_edit_upload", "upload_id"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    correction_id: Mapped[str | None] = mapped_column(Id, ForeignKey("correction.id"), nullable=True)
    pointer: Mapped[str] = mapped_column(Text)
    old_value: Mapped[float] = mapped_column(Float)
    new_value: Mapped[float] = mapped_column(Float)
    reason: Mapped[str] = mapped_column(Text)
    source_page: Mapped[int | None] = mapped_column(Integer, nullable=True)
    actor_role: Mapped[str] = mapped_column(Text)
    actor_label: Mapped[str | None] = mapped_column(Text, nullable=True)
    at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    reverted_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    reverted_by: Mapped[str | None] = mapped_column(Text, nullable=True)
    revert_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


# ---- wave C (010, 011) ----
class AppUser(Base):
    """010: a person behind X-User. Email lower-case and unique. Never deleted: status deactivated."""
    __tablename__ = "app_user"
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    email: Mapped[str] = mapped_column(Text, unique=True)
    name: Mapped[str] = mapped_column(Text)
    role: Mapped[str] = mapped_column(Text)
    partner_slug: Mapped[str | None] = mapped_column(Text, ForeignKey("partner.slug"), nullable=True)
    status: Mapped[str] = mapped_column(Text, default="active", server_default=text("'active'"))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    last_active_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deactivated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    deactivation_reason: Mapped[str | None] = mapped_column(Text, nullable=True)


class Subscription(Base):
    """010: deal_slug null = every deal in the program, including deals added later."""
    __tablename__ = "subscription"
    __table_args__ = (Index("subscription_user", "user_id"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"))
    program_slug: Mapped[str] = mapped_column(Text, ForeignKey("program.slug"))
    deal_slug: Mapped[str | None] = mapped_column(Text, ForeignKey("deal.slug"), nullable=True)
    channels: Mapped[list] = mapped_column(Json, default=lambda: ["in_app"])


class UserPref(Base):
    __tablename__ = "user_pref"
    user_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"), primary_key=True)
    time_zone: Mapped[str | None] = mapped_column(Text, nullable=True)
    date_format: Mapped[str | None] = mapped_column(Text, nullable=True)
    number_format: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class NotificationPref(Base):
    __tablename__ = "notification_pref"
    user_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"), primary_key=True)
    kind: Mapped[str] = mapped_column(Text, primary_key=True)
    in_app: Mapped[bool] = mapped_column(Boolean, default=True)
    digest: Mapped[str] = mapped_column(Text, default="instant")


class SystemSetting(Base):
    __tablename__ = "system_setting"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    value: Mapped[object | None] = mapped_column(Json, nullable=True)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_by: Mapped[str | None] = mapped_column(Text, nullable=True)


class Notification(Base):
    """011: one person's copy of one event."""
    __tablename__ = "notification"
    __table_args__ = (Index("notification_user_created", "user_id", "created_at"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    user_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"))
    kind: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    body: Mapped[str | None] = mapped_column(Text, nullable=True)
    link: Mapped[str] = mapped_column(Text)
    upload_id: Mapped[str | None] = mapped_column(Id, ForeignKey("setrep_upload.id"), nullable=True)
    deal_slug: Mapped[str | None] = mapped_column(Text, nullable=True)
    collection_period: Mapped[str | None] = mapped_column(Text, nullable=True)
    version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    thread_id: Mapped[str | None] = mapped_column(Id, nullable=True)
    note_from_tao: Mapped[str | None] = mapped_column(Text, nullable=True)
    changes: Mapped[list | None] = mapped_column(Json, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    read_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class NotificationEvent(Base):
    """011: an after-the-fact event (a worker status change) already fanned out, so it is sent once."""
    __tablename__ = "notification_event"
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class Thread(Base):
    """011: TAO-internal comments on one finding (finding_id, rule_id copied) or one extracted value (pointer)."""
    __tablename__ = "thread"
    __table_args__ = (Index("thread_upload", "upload_id"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    upload_id: Mapped[str] = mapped_column(Id, ForeignKey("setrep_upload.id"))
    finding_id: Mapped[str | None] = mapped_column(Id, nullable=True)
    pointer: Mapped[str | None] = mapped_column(Text, nullable=True)
    rule_id: Mapped[str | None] = mapped_column(Text, nullable=True)
    status: Mapped[str] = mapped_column(Text, default="open")
    version: Mapped[int | None] = mapped_column(Integer, nullable=True)
    created_by: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    resolved_by: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)
    resolved_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class Comment(Base):
    __tablename__ = "comment"
    __table_args__ = (Index("comment_thread", "thread_id"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    thread_id: Mapped[str] = mapped_column(Id, ForeignKey("thread.id"))
    author_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"))
    body: Mapped[str] = mapped_column(Text)
    mentions: Mapped[list] = mapped_column(Json, default=list)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    edited_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ---- wave D (012): companies, notes, follows, news and adverse media ----
class Company(Base):
    """012: a lending company grouping one or more deals. Every figure shown for it is read from published deal objects."""
    __tablename__ = "company"
    slug: Mapped[str] = mapped_column(Text, primary_key=True)
    name: Mapped[str] = mapped_column(Text)
    aliases: Mapped[list] = mapped_column(Json, default=list)
    industry: Mapped[str | None] = mapped_column(Text, nullable=True)
    naics: Mapped[str | None] = mapped_column(Text, nullable=True)
    headquarters: Mapped[str | None] = mapped_column(Text, nullable=True)
    website: Mapped[str | None] = mapped_column(Text, nullable=True)
    relationship_since: Mapped[str | None] = mapped_column(Text, nullable=True)
    owner_user_id: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)
    # 013 (wave E, decision E7): per-company search settings, TAO only
    news_context_terms: Mapped[list] = mapped_column(Json, default=list, server_default=text("'[]'"))
    news_exclusions: Mapped[list] = mapped_column(Json, default=list, server_default=text("'[]'"))
    news_languages: Mapped[list] = mapped_column(Json, default=lambda: ["en", "fr"], server_default=text("'[\"en\", \"fr\"]'"))
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class CompanyContact(Base):
    __tablename__ = "company_contact"
    __table_args__ = (Index("company_contact_company", "company_slug"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    company_slug: Mapped[str] = mapped_column(Text, ForeignKey("company.slug"))
    name: Mapped[str] = mapped_column(Text)
    role: Mapped[str | None] = mapped_column(Text, nullable=True)
    email: Mapped[str | None] = mapped_column(Text, nullable=True)
    receives: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    removed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CompanyNote(Base):
    """TAO-only analyst note. Never joined by a partner route."""
    __tablename__ = "company_note"
    __table_args__ = (Index("company_note_company", "company_slug"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    company_slug: Mapped[str] = mapped_column(Text, ForeignKey("company.slug"))
    author_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"))
    body: Mapped[str] = mapped_column(Text)
    mentions: Mapped[list] = mapped_column(Json, default=list)
    collection_period: Mapped[str | None] = mapped_column(Text, nullable=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    edited_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    removed_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


class CompanyFollow(Base):
    __tablename__ = "company_follow"
    user_id: Mapped[str] = mapped_column(Id, ForeignKey("app_user.id"), primary_key=True)
    company_slug: Mapped[str] = mapped_column(Text, ForeignKey("company.slug"), primary_key=True)
    created_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())


class NewsRun(Base):
    """One news worker run. The API inserts manual runs (queued); the news worker does the rest."""
    __tablename__ = "news_run"
    __table_args__ = (Index("news_run_queued", "queued_at"),)
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    trigger: Mapped[str] = mapped_column(Text)
    status: Mapped[str] = mapped_column(Text, default="queued", server_default=text("'queued'"))
    queued_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    started_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    finished_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    companies: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    items_added: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    adverse_added: Mapped[int] = mapped_column(Integer, default=0, server_default=text("0"))
    errors: Mapped[list] = mapped_column(Json, default=list)
    stats: Mapped[dict] = mapped_column(Json, default=dict, server_default=text("'{}'"))       # 013
    company_slug: Mapped[str | None] = mapped_column(Text, ForeignKey("company.slug"), nullable=True)   # 014: one-company run
    heartbeat_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)   # 015: stamped by the news worker


class NewsItem(Base):
    __tablename__ = "news_item"
    __table_args__ = (UniqueConstraint("company_slug", "url"), Index("news_item_company_found", "company_slug", "found_at"))
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    company_slug: Mapped[str] = mapped_column(Text, ForeignKey("company.slug"))
    run_id: Mapped[str | None] = mapped_column(Id, ForeignKey("news_run.id"), nullable=True)
    source: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    url: Mapped[str] = mapped_column(Text)
    publisher: Mapped[str | None] = mapped_column(Text, nullable=True)
    published_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    sentiment: Mapped[str] = mapped_column(Text)
    found_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    # 013 (wave E): dates (E3), where the story lives, the Claude check (E2)
    source_date: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    date_status: Mapped[str] = mapped_column(Text, default="source_only", server_default=text("'source_only'"))
    resolved_url: Mapped[str | None] = mapped_column(Text, nullable=True)
    sources: Mapped[list] = mapped_column(Json, default=list, server_default=text("'[]'"))
    language: Mapped[str | None] = mapped_column(Text, nullable=True)
    check_status: Mapped[str] = mapped_column(Text, default="unchecked", server_default=text("'unchecked'"))
    check_confidence: Mapped[float | None] = mapped_column(Numeric(asdecimal=False), nullable=True)
    check_reason: Mapped[str | None] = mapped_column(Text, nullable=True)
    check_model: Mapped[str | None] = mapped_column(Text, nullable=True)
    checked_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    description: Mapped[str | None] = mapped_column(Text, nullable=True)


class AdverseItem(Base):
    __tablename__ = "adverse_item"
    __table_args__ = (UniqueConstraint("company_slug", "url", "category"), Index("adverse_item_company", "company_slug", "state"))
    id: Mapped[str] = mapped_column(Id, primary_key=True, default=new_id)
    company_slug: Mapped[str] = mapped_column(Text, ForeignKey("company.slug"))
    news_item_id: Mapped[str | None] = mapped_column(Id, ForeignKey("news_item.id"), nullable=True)
    category: Mapped[str] = mapped_column(Text)
    title: Mapped[str] = mapped_column(Text)
    url: Mapped[str] = mapped_column(Text)
    publisher: Mapped[str | None] = mapped_column(Text, nullable=True)
    found_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    state: Mapped[str] = mapped_column(Text, default="open", server_default=text("'open'"))
    note: Mapped[str | None] = mapped_column(Text, nullable=True)
    state_by: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)
    state_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)


# ---- wave E (013): paid news sources and the client's credentials ----
class NewsSource(Base):
    """One paid news source. secrets_enc is a Fernet token (NEWS_SECRET_KEY) over a JSON object of the provider's secret
    fields; secrets_last4 maps each set secret field to its last four characters (null when shorter than 12). config holds
    the non-secret fields. Secret values never leave the API (app/news_sources.py)."""
    __tablename__ = "news_source"
    provider: Mapped[str] = mapped_column(Text, primary_key=True)
    enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default=text("false"))
    secrets_enc: Mapped[str | None] = mapped_column(Text, nullable=True)
    secrets_last4: Mapped[dict] = mapped_column(Json, default=dict, server_default=text("'{}'"))
    config: Mapped[dict] = mapped_column(Json, default=dict, server_default=text("'{}'"))
    last_test_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    last_test_ok: Mapped[bool | None] = mapped_column(Boolean, nullable=True)
    last_test_message: Mapped[str | None] = mapped_column(Text, nullable=True)
    updated_at: Mapped[dt.datetime | None] = mapped_column(DateTime(timezone=True), nullable=True)
    updated_by: Mapped[str | None] = mapped_column(Id, ForeignKey("app_user.id"), nullable=True)


# ---- wave F (017): a deal's own names for the rows and columns of its tables ----
class DealLabel(Base):
    """One row where a TAO Admin changed a name; keys are the catalogue in contracts/labels.json (app/labels.py)."""
    __tablename__ = "deal_label"
    deal_slug: Mapped[str] = mapped_column(Text, ForeignKey("deal.slug"), primary_key=True)
    key: Mapped[str] = mapped_column(Text, primary_key=True)
    label: Mapped[str] = mapped_column(Text)
    updated_at: Mapped[dt.datetime] = mapped_column(DateTime(timezone=True), default=utcnow, server_default=func.now())
    updated_by: Mapped[str | None] = mapped_column(Text, nullable=True)
