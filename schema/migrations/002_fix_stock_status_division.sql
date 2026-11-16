-- ============================================================================
-- AlohaWin · Migración 002
-- Corrige una división por cero en v_stock_status.
--
-- Cuando una bebida tiene ventas promedio de 0 (por ejemplo, un día con
-- apertura y cierre idénticos), `stock_qty / avg_14` fallaba al consultar el
-- semáforo. El estado correcto en ese caso es NO_DATA: no hay señal suficiente
-- para calcular días de cobertura.
-- ============================================================================

BEGIN;

CREATE OR REPLACE VIEW v_stock_status AS
SELECT
  l.id                                AS location_id,
  b.id                                AS beverage_id,
  b.sku,
  b.name,
  b.category_id,
  b.supplier_id,
  b.units_per_case,
  b.cost_per_unit,
  s.stock_qty,
  st.avg_14,
  CASE
    WHEN s.stock_qty IS NOT NULL AND st.avg_14 > 0
    THEN ROUND(s.stock_qty / st.avg_14, 1)
    ELSE NULL
  END                                 AS days_of_cover,
  CASE
    WHEN s.stock_qty IS NULL THEN 'NO_DATA'
    WHEN s.stock_qty <= b.critical_stock THEN 'RED'
    WHEN st.avg_14 IS NULL OR st.avg_14 <= 0 THEN 'NO_DATA'
    WHEN s.stock_qty / st.avg_14 <= b.red_max_cover_days THEN 'RED'
    WHEN s.stock_qty / st.avg_14 <= b.yellow_max_cover_days THEN 'YELLOW'
    ELSE 'GREEN'
  END                                 AS status
FROM beverages b
CROSS JOIN locations l
LEFT JOIN v_current_stock s
  ON s.location_id = l.id AND s.beverage_id = b.id
LEFT JOIN v_beverage_sales_stats st
  ON st.location_id = l.id AND st.beverage_id = b.id
WHERE b.is_active
  AND l.is_active;

COMMIT;
