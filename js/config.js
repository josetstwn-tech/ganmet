/**
 * Konfigurasi Dashboard Monitoring Ganti Meter ULP (Standalone)
 * Target dihitung 100% dari jumlah PK/SPK yang diberikan pada DB_GANMET.
 */
window.GANMET_CONFIG = {
  APP_NAME: 'Monitoring Ganti Meter',
  ULP_NAME: 'ULP Pelabuhan Ratu',
  UNIT_CODE: '53631',
  GAS_API_URL: '', // Isi URL Web App Google Apps Script di sini
  SLA_DAYS: {
    EX_DG: 1,
    DEFAULT: 3,
    CRITICAL: 7
  },
  CATEGORIES: [
    'EX DG',
    'LBKB',
    'PASKA 1PH',
    'LPB 1PH',
    '3PHASA'
  ]
};
