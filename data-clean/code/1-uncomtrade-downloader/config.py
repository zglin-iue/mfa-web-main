import os

SUBSCRIPTION_KEY = '4acd7ac0c9bf4581b38628c7ac762d41'

BASE_DIR = os.path.dirname(os.path.abspath(__file__))
CODE_ROOT = os.path.dirname(BASE_DIR)
PROJECT_ROOT = os.path.dirname(CODE_ROOT)
CSV_DIR = os.path.join(BASE_DIR, 'csv_data')
OUTPUT_DIR = os.path.join(PROJECT_ROOT, 'output', '1-download')

YEAR_START = 2005  # 数据下载起始年份
YEAR_END = 2025  # 数据下载结束年份

CONFIG_DIR = os.path.join(CODE_ROOT, '配置文件')
COUNTRY_FILE = os.path.join(CONFIG_DIR, '国家列表.csv')  # 国家列表CSV文件路径
ALUMINUM_HS_FILE = os.path.join(CSV_DIR, '铝产品贸易代码.csv')  # 铝产品HS代码CSV文件路径
PLASTIC_HS_FILE = os.path.join(CSV_DIR, '塑料产品贸易代码.csv')  # 塑料产品HS代码CSV文件路径


CLASSIFICATION_CODE = 'HS'

API_SLEEP_INTERVAL = 0.5  # API调用间隔时间（秒），用于控制请求频率避免被封
MAX_RECORDS_PER_CALL = 250000  # 每次API调用返回的最大记录数

ERROR_LOG = os.path.join(BASE_DIR, 'download_errors.log')  # 错误日志文件路径
SUMMARY_FILE = os.path.join(BASE_DIR, 'download_summary.csv')  # 下载汇总信息CSV文件路径
