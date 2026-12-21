// Supabase 연결 정보. 둘 다 브라우저에 공개되도록 만든 값이다(publishable key).
// 데이터 보호는 데이터베이스의 잠금 규칙(RLS, supabase/migrations)이 맡는다.
// secret / service_role 키는 절대 여기에 넣지 않는다.
export const SUPABASE_URL = 'https://vdlgwicwhxalzjiryeyu.supabase.co';
export const SUPABASE_KEY = 'sb_publishable_dK3yYFFFT18kI-rzLtvkew_QNjB6ELH';
export const cloudConfigured = () => !!(SUPABASE_URL && SUPABASE_KEY);
