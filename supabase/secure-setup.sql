-- Lexis App: güvenli lisans aktivasyonu (Supabase SQL Editor'da bir kez çalıştırın)
--
-- NEDEN: Uygulamanın içindeki publishable (anon) anahtar herkes tarafından okunabilir.
-- `licenses` tablosu anon rolüne açıkken .exe'den anahtarı çıkaran biri tüm key_code
-- değerlerini listeleyebilir, satırları değiştirebilir veya başka cihazların lisansını boşa
-- çıkarabilir. Bu betik tabloyu anon erişimine kapatır ve aktivasyonu tek bir sunucu
-- fonksiyonuna taşır. Uygulama bu fonksiyonu otomatik olarak kullanır (config: rpc = "auto").
--
-- Uygulama sonrası kontrol: anon anahtarla `GET /rest/v1/licenses` boş liste veya hata dönmeli,
-- uygulamadan aktivasyon ise çalışmaya devam etmelidir.

-- 1) Tabloya doğrudan erişimi kapat
alter table public.licenses enable row level security;
revoke all on table public.licenses from anon, authenticated;
-- Not: Dashboard'da anon için daha önce eklenmiş SELECT/UPDATE policy'leri varsa
-- (Authentication > Policies) onları da silin.

-- 2) Aktivasyon fonksiyonu (A: invalid, B: used_other, C/D: ok)
create or replace function public.activate_license(p_key text, p_device text)
returns json
language plpgsql
security definer
set search_path = public
as $$
declare
  r public.licenses%rowtype;
begin
  if p_key is null or length(trim(p_key)) = 0 or p_device is null or length(p_device) < 8 then
    return json_build_object('status', 'invalid');
  end if;

  -- Satırı kilitle: aynı anda iki cihaz aynı anahtarı alamaz.
  select * into r from public.licenses where key_code = trim(p_key) for update;

  if not found then
    return json_build_object('status', 'invalid');                       -- Durum A
  end if;

  if r.is_used and r.device_id is not null and r.device_id <> p_device then
    return json_build_object('status', 'used_other');                    -- Durum B
  end if;

  if r.is_used and r.device_id = p_device then                            -- Durum C
    return json_build_object('status', 'ok', 'already', true, 'license_id', r.id,
                             'exam_scope', r.exam_scope, 'activated_at', r.activated_at);
  end if;

  update public.licenses                                                  -- Durum D
     set is_used = true, device_id = p_device, activated_at = now()
   where id = r.id
  returning * into r;

  return json_build_object('status', 'ok', 'already', false, 'license_id', r.id,
                           'exam_scope', r.exam_scope, 'activated_at', r.activated_at);
end;
$$;

revoke all on function public.activate_license(text, text) from public;
grant execute on function public.activate_license(text, text) to anon;

-- 3) Önerilen: key_code benzersiz olsun
-- alter table public.licenses add constraint licenses_key_code_unique unique (key_code);
