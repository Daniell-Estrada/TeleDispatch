CREATE FUNCTION telegram_id_used_elsewhere(p_telegram_id bigint, p_business_id int) RETURNS boolean
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS
$$
BEGIN
  IF EXISTS (SELECT 1 FROM customers c WHERE c.telegram_id = p_telegram_id AND c.business_id <> p_business_id) THEN
    RETURN true;
  END IF;
  IF EXISTS (SELECT 1 FROM users u JOIN memberships m ON u.id = m.user_id WHERE u.telegram_id = p_telegram_id AND m.business_id <> p_business_id) THEN
    RETURN true;
  END IF;
  RETURN false;
END;
$$;

CREATE FUNCTION telegram_id_business_count(p_telegram_id bigint) RETURNS int
  LANGUAGE plpgsql
  SECURITY DEFINER
  SET search_path = public
AS
$$
DECLARE
  n int;
BEGIN
  SELECT count(DISTINCT business_id) INTO n FROM (
    SELECT c.business_id FROM customers c WHERE c.telegram_id = p_telegram_id
    UNION
    SELECT m.business_id FROM users u JOIN memberships m ON u.id = m.user_id WHERE u.telegram_id = p_telegram_id
  ) t;
  RETURN coalesce(n, 0);
END;
$$;
