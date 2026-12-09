-- ============================================================================
-- ChangoRadar — Fase 2: Usuarios, Perfiles, Hogares Múltiples, Listas Realtime
-- Seguridad: RLS estricto en TODAS las tablas, helpers en `private.*` no expuesto,
-- políticas UPDATE con USING + WITH CHECK, `(SELECT auth.uid())` para initPlan,
-- invitaciones con token hasheado SHA-256 y borrado completo Ley 25.326.
-- ============================================================================

CREATE EXTENSION IF NOT EXISTS pgcrypto WITH SCHEMA extensions;

-- ────────────────────────────────────────────────────────────────────────────
-- 1. Tablas de aplicación (expuestas en `public` con RLS obligatorio)
-- ────────────────────────────────────────────────────────────────────────────
CREATE TABLE IF NOT EXISTS public.households (
    id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    name       text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
    emoji      text NOT NULL DEFAULT '🏠' CHECK (char_length(emoji) <= 12),
    created_by uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.profiles (
    user_id             uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
    display_name        text NOT NULL DEFAULT '' CHECK (char_length(display_name) <= 80),
    avatar_emoji        text NOT NULL DEFAULT '🛒' CHECK (char_length(avatar_emoji) <= 12),
    simple_mode         boolean NOT NULL DEFAULT false,
    preferred_stores    text[] NOT NULL DEFAULT ARRAY['carrefour', 'coto', 'dia', 'disco', 'jumbo', 'vea'],
    exclusion_presets   text[] NOT NULL DEFAULT ARRAY[]::text[],
    custom_exclusions   text[] NOT NULL DEFAULT ARRAY[]::text[],
    monthly_budget_ars  numeric(12, 2) CHECK (monthly_budget_ars IS NULL OR monthly_budget_ars >= 0),
    province            text, -- Reservado (nullable, oculto en UI)
    active_household_id uuid REFERENCES public.households(id) ON DELETE SET NULL,
    created_at          timestamptz NOT NULL DEFAULT now(),
    updated_at          timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.household_members (
    household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    user_id      uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    role         text NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'member')),
    nickname     text NOT NULL DEFAULT '' CHECK (char_length(nickname) <= 60),
    joined_at    timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (household_id, user_id)
);

CREATE INDEX IF NOT EXISTS idx_household_members_user
    ON public.household_members (user_id, household_id);

CREATE TABLE IF NOT EXISTS public.household_invites (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id uuid NOT NULL REFERENCES public.households(id) ON DELETE CASCADE,
    created_by   uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    token_hash   text NOT NULL UNIQUE,
    expires_at   timestamptz NOT NULL DEFAULT (now() + interval '7 days'),
    max_uses     integer NOT NULL DEFAULT 10 CHECK (max_uses BETWEEN 1 AND 100),
    uses_count   integer NOT NULL DEFAULT 0 CHECK (uses_count >= 0),
    revoked      boolean NOT NULL DEFAULT false,
    created_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_household_invites_household
    ON public.household_invites (household_id, expires_at DESC);

CREATE TABLE IF NOT EXISTS public.shopping_lists (
    id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    household_id uuid REFERENCES public.households(id) ON DELETE CASCADE,
    owner_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    name         text NOT NULL DEFAULT 'Changuito principal' CHECK (char_length(trim(name)) BETWEEN 1 AND 80),
    is_default   boolean NOT NULL DEFAULT true,
    created_at   timestamptz NOT NULL DEFAULT now(),
    updated_at   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_shopping_lists_owner
    ON public.shopping_lists (owner_id)
    WHERE household_id IS NULL;

CREATE INDEX IF NOT EXISTS idx_shopping_lists_household
    ON public.shopping_lists (household_id)
    WHERE household_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.list_items (
    id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    list_id     uuid NOT NULL REFERENCES public.shopping_lists(id) ON DELETE CASCADE,
    product_key text,
    query       text NOT NULL CHECK (char_length(trim(query)) BETWEEN 1 AND 200),
    cat         text,
    qty         integer NOT NULL DEFAULT 1 CHECK (qty BETWEEN 1 AND 99),
    checked     boolean NOT NULL DEFAULT false,
    assigned_to uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    added_by    uuid REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at  timestamptz NOT NULL DEFAULT now(),
    updated_at  timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_list_items_list_updated
    ON public.list_items (list_id, updated_at DESC);

CREATE TABLE IF NOT EXISTS public.user_favorites (
    user_id     uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
    product_key text NOT NULL CHECK (char_length(trim(product_key)) BETWEEN 1 AND 160),
    name        text NOT NULL CHECK (char_length(trim(name)) BETWEEN 1 AND 300),
    brand       text NOT NULL DEFAULT '',
    cat         text NOT NULL DEFAULT 'otros',
    created_at  timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, product_key)
);

-- ────────────────────────────────────────────────────────────────────────────
-- 2. Triggers de updated_at y creación automática de perfil al registrarse
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.touch_updated_at()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = ''
AS $$
BEGIN
    NEW.updated_at := now();
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_profiles_updated_at ON public.profiles;
CREATE TRIGGER trg_profiles_updated_at
    BEFORE UPDATE ON public.profiles
    FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_households_updated_at ON public.households;
CREATE TRIGGER trg_households_updated_at
    BEFORE UPDATE ON public.households
    FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_shopping_lists_updated_at ON public.shopping_lists;
CREATE TRIGGER trg_shopping_lists_updated_at
    BEFORE UPDATE ON public.shopping_lists
    FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

DROP TRIGGER IF EXISTS trg_list_items_updated_at ON public.list_items;
CREATE TRIGGER trg_list_items_updated_at
    BEFORE UPDATE ON public.list_items
    FOR EACH ROW EXECUTE FUNCTION private.touch_updated_at();

CREATE OR REPLACE FUNCTION private.handle_new_auth_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
    INSERT INTO public.profiles (user_id, display_name)
    VALUES (
        NEW.id,
        coalesce(
            NULLIF(trim(NEW.raw_user_meta_data->>'full_name'), ''),
            NULLIF(trim(NEW.raw_user_meta_data->>'name'), ''),
            ''
        )
    )
    ON CONFLICT (user_id) DO NOTHING;
    RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created_profile ON auth.users;
CREATE TRIGGER on_auth_user_created_profile
    AFTER INSERT ON auth.users
    FOR EACH ROW EXECUTE FUNCTION private.handle_new_auth_user();

-- ────────────────────────────────────────────────────────────────────────────
-- 3. Helpers RLS en esquema `private` (NO expuesto a PostgREST)
-- ────────────────────────────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION private.is_household_member(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = p_household_id
          AND hm.user_id = (SELECT auth.uid())
    );
$$;

CREATE OR REPLACE FUNCTION private.is_household_owner(p_household_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.household_members hm
        WHERE hm.household_id = p_household_id
          AND hm.user_id = (SELECT auth.uid())
          AND hm.role = 'owner'
    );
$$;

CREATE OR REPLACE FUNCTION private.can_access_list(p_list_id uuid)
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
    SELECT EXISTS (
        SELECT 1
        FROM public.shopping_lists sl
        WHERE sl.id = p_list_id
          AND (
              (sl.household_id IS NULL AND sl.owner_id = (SELECT auth.uid()))
              OR (sl.household_id IS NOT NULL AND private.is_household_member(sl.household_id))
          )
    );
$$;

GRANT USAGE ON SCHEMA private TO authenticated;
REVOKE ALL ON FUNCTION private.is_household_member(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.is_household_owner(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION private.can_access_list(uuid) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION private.is_household_member(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.is_household_owner(uuid) TO authenticated, service_role;
GRANT EXECUTE ON FUNCTION private.can_access_list(uuid) TO authenticated, service_role;

-- ────────────────────────────────────────────────────────────────────────────
-- 4. Row Level Security (RLS) estricto — solo `authenticated` (incluye anónimos)
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.households ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.household_invites ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shopping_lists ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.list_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_favorites ENABLE ROW LEVEL SECURITY;

REVOKE ALL ON public.profiles FROM anon;
REVOKE ALL ON public.households FROM anon;
REVOKE ALL ON public.household_members FROM anon;
REVOKE ALL ON public.household_invites FROM anon;
REVOKE ALL ON public.shopping_lists FROM anon;
REVOKE ALL ON public.list_items FROM anon;
REVOKE ALL ON public.user_favorites FROM anon;

GRANT SELECT, INSERT, UPDATE, DELETE ON public.profiles TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.households TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.household_members TO authenticated;
GRANT SELECT, UPDATE, DELETE ON public.household_invites TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.shopping_lists TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.list_items TO authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.user_favorites TO authenticated;

-- profiles: cada usuario solo ve y edita su propio perfil
DROP POLICY IF EXISTS "profiles_select_own" ON public.profiles;
CREATE POLICY "profiles_select_own" ON public.profiles
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "profiles_update_own" ON public.profiles;
CREATE POLICY "profiles_update_own" ON public.profiles
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()))
    WITH CHECK (
        user_id = (SELECT auth.uid())
        AND (active_household_id IS NULL OR private.is_household_member(active_household_id))
    );

DROP POLICY IF EXISTS "profiles_delete_own" ON public.profiles;
CREATE POLICY "profiles_delete_own" ON public.profiles
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- households: solo miembros ven; solo owners editan/eliminan
DROP POLICY IF EXISTS "households_select_member" ON public.households;
CREATE POLICY "households_select_member" ON public.households
    FOR SELECT TO authenticated
    USING (private.is_household_member(id));

DROP POLICY IF EXISTS "households_insert_creator" ON public.households;
CREATE POLICY "households_insert_creator" ON public.households
    FOR INSERT TO authenticated
    WITH CHECK (created_by = (SELECT auth.uid()));

DROP POLICY IF EXISTS "households_update_owner" ON public.households;
CREATE POLICY "households_update_owner" ON public.households
    FOR UPDATE TO authenticated
    USING (private.is_household_owner(id))
    WITH CHECK (private.is_household_owner(id));

DROP POLICY IF EXISTS "households_delete_owner" ON public.households;
CREATE POLICY "households_delete_owner" ON public.households
    FOR DELETE TO authenticated
    USING (private.is_household_owner(id));

-- household_members: miembros ven a sus compañeros; uno puede actualizar su nickname o salir
DROP POLICY IF EXISTS "hm_select_same_household" ON public.household_members;
CREATE POLICY "hm_select_same_household" ON public.household_members
    FOR SELECT TO authenticated
    USING (private.is_household_member(household_id));

DROP POLICY IF EXISTS "hm_update_self_or_owner" ON public.household_members;
CREATE POLICY "hm_update_self_or_owner" ON public.household_members
    FOR UPDATE TO authenticated
    USING (user_id = (SELECT auth.uid()) OR private.is_household_owner(household_id))
    WITH CHECK (
        (user_id = (SELECT auth.uid()) AND (role = 'member' OR private.is_household_owner(household_id)))
        OR private.is_household_owner(household_id)
    );

DROP POLICY IF EXISTS "hm_delete_self_or_owner" ON public.household_members;
CREATE POLICY "hm_delete_self_or_owner" ON public.household_members
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()) OR private.is_household_owner(household_id));

-- household_invites: miembros ven metadatos; creación pasa por RPC con token hasheado
DROP POLICY IF EXISTS "invites_select_member" ON public.household_invites;
CREATE POLICY "invites_select_member" ON public.household_invites
    FOR SELECT TO authenticated
    USING (private.is_household_member(household_id));

DROP POLICY IF EXISTS "invites_update_member" ON public.household_invites;
CREATE POLICY "invites_update_member" ON public.household_invites
    FOR UPDATE TO authenticated
    USING (private.is_household_member(household_id))
    WITH CHECK (private.is_household_member(household_id));

DROP POLICY IF EXISTS "invites_delete_owner" ON public.household_invites;
CREATE POLICY "invites_delete_owner" ON public.household_invites
    FOR DELETE TO authenticated
    USING (private.is_household_owner(household_id));

-- shopping_lists: personales del dueño o compartidas del Hogar
DROP POLICY IF EXISTS "lists_select_accessible" ON public.shopping_lists;
CREATE POLICY "lists_select_accessible" ON public.shopping_lists
    FOR SELECT TO authenticated
    USING (
        (household_id IS NULL AND owner_id = (SELECT auth.uid()))
        OR (household_id IS NOT NULL AND private.is_household_member(household_id))
    );

DROP POLICY IF EXISTS "lists_insert_accessible" ON public.shopping_lists;
CREATE POLICY "lists_insert_accessible" ON public.shopping_lists
    FOR INSERT TO authenticated
    WITH CHECK (
        owner_id = (SELECT auth.uid())
        AND (household_id IS NULL OR private.is_household_member(household_id))
    );

DROP POLICY IF EXISTS "lists_update_accessible" ON public.shopping_lists;
CREATE POLICY "lists_update_accessible" ON public.shopping_lists
    FOR UPDATE TO authenticated
    USING (
        (household_id IS NULL AND owner_id = (SELECT auth.uid()))
        OR (household_id IS NOT NULL AND private.is_household_member(household_id))
    )
    WITH CHECK (
        (household_id IS NULL AND owner_id = (SELECT auth.uid()))
        OR (household_id IS NOT NULL AND private.is_household_member(household_id))
    );

DROP POLICY IF EXISTS "lists_delete_accessible" ON public.shopping_lists;
CREATE POLICY "lists_delete_accessible" ON public.shopping_lists
    FOR DELETE TO authenticated
    USING (
        (household_id IS NULL AND owner_id = (SELECT auth.uid()))
        OR (household_id IS NOT NULL AND private.is_household_owner(household_id))
    );

-- list_items: acceso heredado de la lista (personal o del Hogar)
DROP POLICY IF EXISTS "items_select_accessible" ON public.list_items;
CREATE POLICY "items_select_accessible" ON public.list_items
    FOR SELECT TO authenticated
    USING (private.can_access_list(list_id));

DROP POLICY IF EXISTS "items_insert_accessible" ON public.list_items;
CREATE POLICY "items_insert_accessible" ON public.list_items
    FOR INSERT TO authenticated
    WITH CHECK (private.can_access_list(list_id));

DROP POLICY IF EXISTS "items_update_accessible" ON public.list_items;
CREATE POLICY "items_update_accessible" ON public.list_items
    FOR UPDATE TO authenticated
    USING (private.can_access_list(list_id))
    WITH CHECK (private.can_access_list(list_id));

DROP POLICY IF EXISTS "items_delete_accessible" ON public.list_items;
CREATE POLICY "items_delete_accessible" ON public.list_items
    FOR DELETE TO authenticated
    USING (private.can_access_list(list_id));

-- user_favorites: estrictamente del usuario
DROP POLICY IF EXISTS "favorites_select_own" ON public.user_favorites;
CREATE POLICY "favorites_select_own" ON public.user_favorites
    FOR SELECT TO authenticated
    USING (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "favorites_insert_own" ON public.user_favorites;
CREATE POLICY "favorites_insert_own" ON public.user_favorites
    FOR INSERT TO authenticated
    WITH CHECK (user_id = (SELECT auth.uid()));

DROP POLICY IF EXISTS "favorites_delete_own" ON public.user_favorites;
CREATE POLICY "favorites_delete_own" ON public.user_favorites
    FOR DELETE TO authenticated
    USING (user_id = (SELECT auth.uid()));

-- ────────────────────────────────────────────────────────────────────────────
-- 5. RPCs transaccionales de Hogares, Invitaciones WhatsApp y Borrado Ley 25.326
-- ────────────────────────────────────────────────────────────────────────────

-- Asegura perfil y lista personal por defecto (útil al migrar localStorage)
CREATE OR REPLACE FUNCTION public.ensure_personal_list()
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid     uuid := (SELECT auth.uid());
    v_list_id uuid;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Debés iniciar sesión primero';
    END IF;

    INSERT INTO public.profiles (user_id)
    VALUES (v_uid)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT id INTO v_list_id
    FROM public.shopping_lists
    WHERE owner_id = v_uid AND household_id IS NULL
    ORDER BY is_default DESC, created_at ASC
    LIMIT 1;

    IF v_list_id IS NULL THEN
        INSERT INTO public.shopping_lists (household_id, owner_id, name, is_default)
        VALUES (NULL, v_uid, 'Mi Changuito Personal', true)
        RETURNING id INTO v_list_id;
    END IF;

    RETURN v_list_id;
END;
$$;

-- Crea un nuevo Hogar, agrega al creador como owner y crea su lista compartida
CREATE OR REPLACE FUNCTION public.create_household_with_list(
    p_name     text,
    p_emoji    text DEFAULT '🏠',
    p_nickname text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid          uuid := (SELECT auth.uid());
    v_clean_name   text := trim(coalesce(p_name, ''));
    v_clean_emoji  text := coalesce(NULLIF(trim(p_emoji), ''), '🏠');
    v_nick         text;
    v_household_id uuid;
    v_list_id      uuid;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Debés iniciar sesión primero';
    END IF;
    IF char_length(v_clean_name) < 1 OR char_length(v_clean_name) > 80 THEN
        RAISE EXCEPTION 'El nombre del hogar debe tener entre 1 y 80 caracteres';
    END IF;

    INSERT INTO public.profiles (user_id)
    VALUES (v_uid)
    ON CONFLICT (user_id) DO NOTHING;

    SELECT coalesce(NULLIF(trim(p_nickname), ''), NULLIF(trim(display_name), ''), 'Creador')
      INTO v_nick
      FROM public.profiles
     WHERE user_id = v_uid;

    INSERT INTO public.households (name, emoji, created_by)
    VALUES (v_clean_name, left(v_clean_emoji, 12), v_uid)
    RETURNING id INTO v_household_id;

    INSERT INTO public.household_members (household_id, user_id, role, nickname)
    VALUES (v_household_id, v_uid, 'owner', left(v_nick, 60));

    INSERT INTO public.shopping_lists (household_id, owner_id, name, is_default)
    VALUES (v_household_id, v_uid, 'Changuito de ' || v_clean_name, true)
    RETURNING id INTO v_list_id;

    UPDATE public.profiles
       SET active_household_id = v_household_id
     WHERE user_id = v_uid;

    RETURN jsonb_build_object(
        'household_id', v_household_id,
        'list_id', v_list_id,
        'name', v_clean_name,
        'emoji', left(v_clean_emoji, 12)
    );
END;
$$;

-- Genera un token de invitación criptográfico (almacena solo SHA-256)
CREATE OR REPLACE FUNCTION public.create_household_invite(
    p_household_id  uuid,
    p_expires_hours integer DEFAULT 168,
    p_max_uses      integer DEFAULT 10
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid        uuid := (SELECT auth.uid());
    v_raw_token  text;
    v_hash       text;
    v_expires_at timestamptz := now() + make_interval(hours => LEAST(GREATEST(coalesce(p_expires_hours, 168), 1), 720));
    v_hh_name    text;
BEGIN
    IF v_uid IS NULL OR NOT private.is_household_member(p_household_id) THEN
        RAISE EXCEPTION 'No tenés permiso para invitar a este hogar';
    END IF;

    SELECT name INTO v_hh_name FROM public.households WHERE id = p_household_id;
    v_raw_token := encode(extensions.gen_random_bytes(16), 'hex');
    v_hash := encode(extensions.digest(convert_to(v_raw_token, 'UTF8'), 'sha256'), 'hex');

    INSERT INTO public.household_invites (
        household_id, created_by, token_hash, expires_at, max_uses
    ) VALUES (
        p_household_id, v_uid, v_hash, v_expires_at, LEAST(GREATEST(coalesce(p_max_uses, 10), 1), 100)
    );

    RETURN jsonb_build_object(
        'token', v_raw_token,
        'household_id', p_household_id,
        'household_name', v_hh_name,
        'expires_at', v_expires_at
    );
END;
$$;

-- Acepta una invitación de Hogar (idempotente si ya sos miembro)
CREATE OR REPLACE FUNCTION public.accept_household_invite(
    p_token    text,
    p_nickname text DEFAULT ''
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid            uuid := (SELECT auth.uid());
    v_hash           text := encode(extensions.digest(convert_to(trim(coalesce(p_token, '')), 'UTF8'), 'sha256'), 'hex');
    v_inv            record;
    v_already_member boolean := false;
    v_nick           text;
    v_hh_name        text;
    v_list_id        uuid;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Debés iniciar sesión primero';
    END IF;

    SELECT * INTO v_inv
    FROM public.household_invites
    WHERE token_hash = v_hash
    FOR UPDATE;

    IF NOT FOUND OR v_inv.revoked OR v_inv.expires_at < now() THEN
        RAISE EXCEPTION 'El link de invitación es inválido o venció';
    END IF;

    SELECT EXISTS (
        SELECT 1 FROM public.household_members
        WHERE household_id = v_inv.household_id AND user_id = v_uid
    ) INTO v_already_member;

    IF NOT v_already_member AND v_inv.uses_count >= v_inv.max_uses THEN
        RAISE EXCEPTION 'Esta invitación alcanzó el límite máximo de usos';
    END IF;

    INSERT INTO public.profiles (user_id)
    VALUES (v_uid)
    ON CONFLICT (user_id) DO NOTHING;

    IF NOT v_already_member THEN
        SELECT coalesce(NULLIF(trim(p_nickname), ''), NULLIF(trim(display_name), ''), 'Miembro')
          INTO v_nick
          FROM public.profiles
         WHERE user_id = v_uid;

        INSERT INTO public.household_members (household_id, user_id, role, nickname)
        VALUES (v_inv.household_id, v_uid, 'member', left(v_nick, 60))
        ON CONFLICT (household_id, user_id) DO NOTHING;

        UPDATE public.household_invites
           SET uses_count = uses_count + 1
         WHERE id = v_inv.id;
    END IF;

    UPDATE public.profiles
       SET active_household_id = v_inv.household_id
     WHERE user_id = v_uid;

    SELECT name INTO v_hh_name FROM public.households WHERE id = v_inv.household_id;
    SELECT id INTO v_list_id
    FROM public.shopping_lists
    WHERE household_id = v_inv.household_id
    ORDER BY is_default DESC, created_at ASC
    LIMIT 1;

    RETURN jsonb_build_object(
        'household_id', v_inv.household_id,
        'household_name', v_hh_name,
        'default_list_id', v_list_id,
        'already_member', v_already_member
    );
END;
$$;

-- Salir de un Hogar (promueve otro owner o borra el hogar si eras el último miembro)
CREATE OR REPLACE FUNCTION public.leave_household(
    p_household_id uuid
)
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid            uuid := (SELECT auth.uid());
    v_remaining      integer;
    v_owners_left    integer;
    v_next_owner_uid uuid;
BEGIN
    IF v_uid IS NULL OR NOT private.is_household_member(p_household_id) THEN
        RAISE EXCEPTION 'No pertenecés a este hogar';
    END IF;

    DELETE FROM public.household_members
    WHERE household_id = p_household_id AND user_id = v_uid;

    UPDATE public.profiles
       SET active_household_id = NULL
     WHERE user_id = v_uid AND active_household_id = p_household_id;

    SELECT count(*), count(*) FILTER (WHERE role = 'owner')
      INTO v_remaining, v_owners_left
      FROM public.household_members
     WHERE household_id = p_household_id;

    IF v_remaining = 0 THEN
        DELETE FROM public.households WHERE id = p_household_id;
        RETURN jsonb_build_object('left', true, 'household_deleted', true);
    ELSIF v_owners_left = 0 THEN
        SELECT user_id INTO v_next_owner_uid
        FROM public.household_members
        WHERE household_id = p_household_id
        ORDER BY joined_at ASC
        LIMIT 1;

        UPDATE public.household_members
           SET role = 'owner'
         WHERE household_id = p_household_id AND user_id = v_next_owner_uid;
    END IF;

    RETURN jsonb_build_object('left', true, 'household_deleted', false);
END;
$$;

-- Borrado completo de cuenta y datos personales (Ley 25.326 Argentina)
CREATE OR REPLACE FUNCTION public.delete_my_account()
RETURNS jsonb
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = ''
AS $$
DECLARE
    v_uid uuid := (SELECT auth.uid());
    v_hh  record;
BEGIN
    IF v_uid IS NULL THEN
        RAISE EXCEPTION 'Debés iniciar sesión primero';
    END IF;

    -- Salir ordenadamente de todos los hogares para no dejar hogares huérfanos sin owner
    FOR v_hh IN
        SELECT household_id FROM public.household_members WHERE user_id = v_uid
    LOOP
        PERFORM public.leave_household(v_hh.household_id);
    END LOOP;

    DELETE FROM public.shopping_lists WHERE owner_id = v_uid AND household_id IS NULL;
    DELETE FROM public.user_favorites WHERE user_id = v_uid;
    DELETE FROM public.profiles WHERE user_id = v_uid;
    DELETE FROM auth.users WHERE id = v_uid;

    RETURN jsonb_build_object('deleted', true, 'user_id', v_uid);
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_personal_list() FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_household_with_list(text, text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.create_household_invite(uuid, integer, integer) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.accept_household_invite(text, text) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.leave_household(uuid) FROM PUBLIC, anon;
REVOKE ALL ON FUNCTION public.delete_my_account() FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.ensure_personal_list() TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_household_with_list(text, text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.create_household_invite(uuid, integer, integer) TO authenticated;
GRANT EXECUTE ON FUNCTION public.accept_household_invite(text, text) TO authenticated;
GRANT EXECUTE ON FUNCTION public.leave_household(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.delete_my_account() TO authenticated;

-- ────────────────────────────────────────────────────────────────────────────
-- 6. Habilitar Realtime (REPLICA IDENTITY FULL + publicación supabase_realtime)
-- ────────────────────────────────────────────────────────────────────────────
ALTER TABLE public.list_items REPLICA IDENTITY FULL;
ALTER TABLE public.household_members REPLICA IDENTITY FULL;

DO $$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime') THEN
        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'list_items'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.list_items;
        END IF;

        IF NOT EXISTS (
            SELECT 1 FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'household_members'
        ) THEN
            ALTER PUBLICATION supabase_realtime ADD TABLE public.household_members;
        END IF;
    END IF;
END $$;
