-- ============================================================================
-- ChangoRadar — pgTAP Test Suite Fase 2 (Multi-Household RLS, Invites, Ley 25.326)
-- ============================================================================

BEGIN;

SELECT plan(10);

-- Crear 3 usuarios simulados: Alice (crea hogar), Bob (se une por invite), Eve (intrusa)
INSERT INTO auth.users (id, instance_id, aud, role, email, raw_user_meta_data, created_at, updated_at)
VALUES
    ('11111111-1111-1111-1111-111111111111', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'alice@example.test', '{"name":"Alice"}'::jsonb, now(), now()),
    ('22222222-2222-2222-2222-222222222222', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'bob@example.test', '{"name":"Bob"}'::jsonb, now(), now()),
    ('33333333-3333-3333-3333-333333333333', '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'eve@example.test', '{"name":"Eve"}'::jsonb, now(), now());

-- Test 1: Trigger auto-creó los 3 perfiles
SELECT is(
    (SELECT count(*)::int FROM public.profiles WHERE user_id IN (
        '11111111-1111-1111-1111-111111111111',
        '22222222-2222-2222-2222-222222222222',
        '33333333-3333-3333-3333-333333333333'
    )),
    3,
    'Trigger on_auth_user_created_profile crea perfiles automáticamente'
);

-- Actuar como Alice
SET LOCAL ROLE authenticated;
SELECT set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);

-- Crear Hogar + invitación + agregar ítem
CREATE TEMP TABLE _test_ctx AS
SELECT
    (hh->>'household_id')::uuid AS hh_id,
    (hh->>'list_id')::uuid AS list_id,
    (public.create_household_invite((hh->>'household_id')::uuid, 24, 5)->>'token') AS invite_token
FROM (SELECT public.create_household_with_list('Casa Pareja', '❤️', 'Alice') AS hh) q;

INSERT INTO public.list_items (list_id, query, qty)
SELECT list_id, 'Yerba Playadito 1kg', 2 FROM _test_ctx;

-- Test 2: Alice ve su hogar y su ítem
SELECT is((SELECT count(*)::int FROM public.households), 1, 'Alice ve exactamente su hogar');
SELECT is((SELECT count(*)::int FROM public.list_items), 1, 'Alice ve el ítem agregado');

-- Actuar como Eve (intrusa fuera del hogar)
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);

-- Test 3 & 4: Eve NO puede ver el hogar ni los ítems de Alice
SELECT is((SELECT count(*)::int FROM public.households), 0, 'Eve no puede ver hogares ajenos');
SELECT is((SELECT count(*)::int FROM public.list_items), 0, 'Eve no puede ver ítems de hogares ajenos');

-- Test 5: Eve NO puede insertar en la lista de Alice
SELECT throws_ok(
    $$INSERT INTO public.list_items (list_id, query, qty) SELECT list_id, 'Hack', 1 FROM _test_ctx$$,
    '42501',
    NULL,
    'RLS bloquea INSERT de Eve en lista ajena'
);

-- Actuar como Bob y aceptar la invitación
SELECT set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
SELECT ok(
    ((public.accept_household_invite((SELECT invite_token FROM _test_ctx), 'Bob')->>'already_member')::boolean = false),
    'Bob se une al hogar de Alice mediante token de invitación'
);

-- Test 7: Bob ahora ve el ítem de Alice y puede tildarlo (checked = true)
SELECT is((SELECT count(*)::int FROM public.list_items), 1, 'Bob ve la lista compartida en tiempo real');

UPDATE public.list_items SET checked = true WHERE list_id = (SELECT list_id FROM _test_ctx);
SELECT is((SELECT count(*)::int FROM public.list_items WHERE checked = true), 1, 'Bob puede tildar ítems del hogar compartido');

-- Test 9: Eve borra su propia cuenta (Ley 25.326)
SELECT set_config('request.jwt.claim.sub', '33333333-3333-3333-3333-333333333333', true);
SELECT ok(
    ((public.delete_my_account()->>'deleted')::boolean = true),
    'delete_my_account elimina la cuenta y datos propios (Ley 25.326)'
);

SELECT * FROM finish();
ROLLBACK;
