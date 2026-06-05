#!/usr/bin/env python3
# -*- coding: utf-8 -*-
"""
CSV数据导入MySQL数据库脚本
使用分区表方案，支持分批导入，处理大文件
包含三个表：
1. raw_trade_data - 原始数据表
2. hs_conversion_results - HS转换结果表
3. re_import_export_processing - 再进口与再出口处理表
"""

import os
import sys
import glob
import pandas as pd
import pymysql
from pymysql.cursors import DictCursor
from pathlib import Path
import logging
from typing import Optional, List, Dict, Tuple

# 配置日志
logging.basicConfig(
    level=logging.INFO,
    format='%(asctime)s - %(levelname)s - %(message)s'
)
logger = logging.getLogger(__name__)

# 数据库配置
DB_CONFIG = {
    'host': 'localhost',
    'user': 'root',
    'password': '254682667',
    'charset': 'utf8mb4',
    'cursorclass': DictCursor
}

# 数据库名称
DATABASE_NAME = 'uncomtrade_data_analysis'

# 基础路径
BASE_PATH = Path('/Users/linzg/Desktop/CAS Trade Data Analysis Project 2026')

# 数据路径配置
PATHS = {
    'raw_trade': BASE_PATH / 'data' / 'downloaded_data' / '铝物质流' / '铝产品与塑料05-24',
    'hs_conversion': BASE_PATH / 'data' / 'output' / '铝物质流' / '铝产品与塑料05-24' / 'hs转换结果',
    're_import_export': BASE_PATH / 'data' / 'output' / '铝物质流' / '铝产品与塑料05-24' / '再进口再出口处理',
}

# 表名定义（规范命名 - 分区表）
TABLE_NAMES = {
    'raw_trade': 'raw_trade_data',
    'hs_conversion': 'hs_conversion_results',
    're_import_export': 're_import_export_processing',
}


class MySQLCSVImporter:
    """CSV数据导入MySQL的类 - 分区表方案"""
    
    def __init__(self, db_config: Dict):
        self.db_config = db_config
        self.connection = None
        
    def connect(self, database: Optional[str] = None):
        """连接数据库"""
        config = self.db_config.copy()
        if database:
            config['database'] = database
        
        try:
            self.connection = pymysql.connect(**config)
            logger.info(f"成功连接到数据库: {database or '(default)'}")
            return True
        except Exception as e:
            logger.error(f"数据库连接失败: {e}")
            return False
    
    def disconnect(self):
        """断开数据库连接"""
        if self.connection:
            self.connection.close()
            logger.info("数据库连接已断开")
    
    def create_database(self, db_name: str):
        """创建数据库"""
        if not self.connect():
            return False
        
        try:
            with self.connection.cursor() as cursor:
                cursor.execute(f"CREATE DATABASE IF NOT EXISTS {db_name} CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci")
            self.connection.commit()
            logger.info(f"数据库 {db_name} 创建成功或已存在")
            return True
        except Exception as e:
            logger.error(f"创建数据库失败: {e}")
            return False
        finally:
            self.disconnect()
    
    def generate_partitions(self, start_year: int, end_year: int) -> str:
        """生成分区定义SQL"""
        partitions = []
        for year in range(start_year, end_year + 1):
            partitions.append(f"PARTITION p{year} VALUES LESS THAN ({year + 1})")
        partitions.append("PARTITION p_future VALUES LESS THAN MAXVALUE")
        return ',\n    '.join(partitions)
    
    def create_raw_trade_table(self, table_name: str, start_year: int = 2005, end_year: int = 2024):
        """
        创建原始数据表（分区表）
        
        Args:
            table_name: 表名
            start_year: 起始年份
            end_year: 结束年份
        """
        partitions_sql = self.generate_partitions(start_year, end_year)
        
        sql = f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            id BIGINT AUTO_INCREMENT,
            year INT NOT NULL,
            typeCode VARCHAR(10),
            freqCode VARCHAR(10),
            refPeriodId VARCHAR(20),
            refYear INT,
            refMonth INT,
            period INT,
            reporterCode VARCHAR(20),
            reporterISO VARCHAR(10),
            reporterDesc VARCHAR(255),
            flowCode VARCHAR(10),
            flowDesc VARCHAR(50),
            partnerCode VARCHAR(20),
            partnerISO VARCHAR(10),
            partnerDesc VARCHAR(255),
            partner2Code VARCHAR(20),
            partner2ISO VARCHAR(10),
            partner2Desc VARCHAR(255),
            classificationCode VARCHAR(20),
            classificationSearchCode VARCHAR(20),
            isOriginalClassification BOOLEAN,
            cmdCode VARCHAR(20),
            cmdDesc TEXT,
            aggrLevel INT,
            isLeaf BOOLEAN,
            customsCode VARCHAR(20),
            customsDesc VARCHAR(255),
            mosCode VARCHAR(20),
            motCode VARCHAR(20),
            motDesc VARCHAR(255),
            qtyUnitCode VARCHAR(20),
            qtyUnitAbbr VARCHAR(20),
            qty DOUBLE,
            isQtyEstimated BOOLEAN,
            altQtyUnitCode VARCHAR(20),
            altQtyUnitAbbr VARCHAR(20),
            altQty DOUBLE,
            isAltQtyEstimated BOOLEAN,
            netWgt DOUBLE,
            isNetWgtEstimated BOOLEAN,
            grossWgt DOUBLE,
            isGrossWgtEstimated BOOLEAN,
            cifvalue DOUBLE,
            fobvalue DOUBLE,
            primaryValue DOUBLE,
            legacyEstimationFlag INT,
            isReported BOOLEAN,
            isAggregate BOOLEAN,
            PRIMARY KEY (id, year),
            INDEX idx_year (year),
            INDEX idx_cmdCode (cmdCode),
            INDEX idx_reporter (reporterCode),
            INDEX idx_partner (partnerCode),
            INDEX idx_flow (flowCode)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        PARTITION BY RANGE (year) (
            {partitions_sql}
        )
        """
        try:
            with self.connection.cursor() as cursor:
                cursor.execute(sql)
            self.connection.commit()
            logger.info(f"原始数据表 {table_name} 创建成功或已存在 (年份: {start_year}-{end_year})")
            return True
        except Exception as e:
            logger.error(f"创建原始数据表 {table_name} 失败: {e}")
            return False
    
    def create_hs_conversion_table(self, table_name: str, start_year: int = 2005, end_year: int = 2024):
        """
        创建HS转换结果表（分区表）
        
        Args:
            table_name: 表名
            start_year: 起始年份
            end_year: 结束年份
        """
        partitions_sql = self.generate_partitions(start_year, end_year)
        
        sql = f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            id BIGINT AUTO_INCREMENT,
            year INT NOT NULL,
            reporterCode VARCHAR(20),
            flowCode VARCHAR(10),
            partnerCode VARCHAR(20),
            cmdCode VARCHAR(20),
            primaryValue DOUBLE,
            cifvalue DOUBLE,
            fobvalue DOUBLE,
            netWgt DOUBLE,
            grossWgt DOUBLE,
            qty DOUBLE,
            classificationCode VARCHAR(10),
            isOriginalClassification BOOLEAN,
            aggrLevel INT,
            reporterISO VARCHAR(10),
            reporterDesc VARCHAR(255),
            partnerISO VARCHAR(10),
            partnerDesc VARCHAR(255),
            flowDesc VARCHAR(50),
            refYear INT,
            period INT,
            mapping_type VARCHAR(50),
            allocation_method VARCHAR(100),
            source_hs_code VARCHAR(255),
            primaryValue_flag_estimated BOOLEAN,
            cifvalue_flag_estimated BOOLEAN,
            fobvalue_flag_estimated BOOLEAN,
            netWgt_flag_estimated BOOLEAN,
            grossWgt_flag_estimated BOOLEAN,
            qty_flag_estimated BOOLEAN,
            PRIMARY KEY (id, year),
            INDEX idx_year (year),
            INDEX idx_cmdCode (cmdCode),
            INDEX idx_reporter (reporterCode),
            INDEX idx_partner (partnerCode),
            INDEX idx_flow (flowCode)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        PARTITION BY RANGE (year) (
            {partitions_sql}
        )
        """
        try:
            with self.connection.cursor() as cursor:
                cursor.execute(sql)
            self.connection.commit()
            logger.info(f"HS转换结果表 {table_name} 创建成功或已存在 (年份: {start_year}-{end_year})")
            return True
        except Exception as e:
            logger.error(f"创建HS转换结果表 {table_name} 失败: {e}")
            return False
    
    def create_re_import_export_table(self, table_name: str, start_year: int = 2005, end_year: int = 2024):
        """
        创建再进口与再出口处理表（分区表）
        
        Args:
            table_name: 表名
            start_year: 起始年份
            end_year: 结束年份
        """
        partitions_sql = self.generate_partitions(start_year, end_year)
        
        sql = f"""
        CREATE TABLE IF NOT EXISTS {table_name} (
            id BIGINT AUTO_INCREMENT,
            year INT NOT NULL,
            typeCode VARCHAR(10),
            freqCode VARCHAR(10),
            refPeriodId VARCHAR(20),
            refYear INT,
            refMonth INT,
            period INT,
            reporterCode VARCHAR(20),
            reporterISO VARCHAR(10),
            reporterDesc VARCHAR(255),
            flowCode VARCHAR(10),
            flowDesc VARCHAR(50),
            partnerCode VARCHAR(20),
            partnerISO VARCHAR(10),
            partnerDesc VARCHAR(255),
            partner2Code VARCHAR(20),
            partner2ISO VARCHAR(10),
            partner2Desc VARCHAR(255),
            classificationCode VARCHAR(20),
            classificationSearchCode VARCHAR(20),
            isOriginalClassification BOOLEAN,
            cmdCode VARCHAR(20),
            cmdDesc TEXT,
            aggrLevel INT,
            isLeaf BOOLEAN,
            customsCode VARCHAR(20),
            customsDesc VARCHAR(255),
            mosCode VARCHAR(20),
            motCode VARCHAR(20),
            motDesc VARCHAR(255),
            qtyUnitCode VARCHAR(20),
            qtyUnitAbbr VARCHAR(20),
            qty DOUBLE,
            isQtyEstimated BOOLEAN,
            altQtyUnitCode VARCHAR(20),
            altQtyUnitAbbr VARCHAR(20),
            altQty DOUBLE,
            isAltQtyEstimated BOOLEAN,
            netWgt DOUBLE,
            isNetWgtEstimated BOOLEAN,
            grossWgt DOUBLE,
            isGrossWgtEstimated BOOLEAN,
            cifvalue DOUBLE,
            fobvalue DOUBLE,
            primaryValue DOUBLE,
            legacyEstimationFlag INT,
            isReported BOOLEAN,
            isAggregate BOOLEAN,
            PRIMARY KEY (id, year),
            INDEX idx_year (year),
            INDEX idx_cmdCode (cmdCode),
            INDEX idx_reporter (reporterCode),
            INDEX idx_partner (partnerCode),
            INDEX idx_flow (flowCode)
        ) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci
        PARTITION BY RANGE (year) (
            {partitions_sql}
        )
        """
        try:
            with self.connection.cursor() as cursor:
                cursor.execute(sql)
            self.connection.commit()
            logger.info(f"再进口与再出口处理表 {table_name} 创建成功或已存在 (年份: {start_year}-{end_year})")
            return True
        except Exception as e:
            logger.error(f"创建再进口与再出口处理表 {table_name} 失败: {e}")
            return False
    
    def add_partition(self, table_name: str, new_year: int):
        """
        为现有表添加新的分区
        
        Args:
            table_name: 表名
            new_year: 新年份
        """
        try:
            # 先检查分区是否已存在
            with self.connection.cursor() as cursor:
                cursor.execute(f"""
                    SELECT PARTITION_NAME 
                    FROM information_schema.PARTITIONS 
                    WHERE TABLE_SCHEMA = DATABASE() 
                    AND TABLE_NAME = '{table_name}' 
                    AND PARTITION_NAME = 'p{new_year}'
                """)
                if cursor.fetchone():
                    logger.info(f"分区 p{new_year} 已存在，无需添加")
                    return True
                
                # 删除MAXVALUE分区
                cursor.execute(f"ALTER TABLE {table_name} DROP PARTITION p_future")
                
                # 添加新年份分区和新的MAXVALUE分区
                sql = f"""
                ALTER TABLE {table_name} ADD PARTITION (
                    PARTITION p{new_year} VALUES LESS THAN ({new_year + 1}),
                    PARTITION p_future VALUES LESS THAN MAXVALUE
                )
                """
                cursor.execute(sql)
            
            self.connection.commit()
            logger.info(f"成功为表 {table_name} 添加分区 p{new_year}")
            return True
        except Exception as e:
            logger.error(f"添加分区失败: {e}")
            self.connection.rollback()
            return False
    
    def import_csv_to_table(self, csv_path: Path, table_name: str, year: int, chunksize: int = 100000):
        """
        将CSV文件导入到指定表（分区表）
        
        Args:
            csv_path: CSV文件路径
            table_name: 目标表名
            year: 数据年份（用于分区）
            chunksize: 每批导入的行数
        """
        logger.info(f"开始导入文件: {csv_path} -> 表: {table_name} -> 分区: p{year}")
        
        try:
            # 先读取第一行获取列名
            first_chunk = pd.read_csv(csv_path, nrows=1)
            columns = first_chunk.columns.tolist()
            
            # 添加year列到列名列表
            columns_with_year = ['year'] + columns
            
            # 分批读取CSV
            chunk_count = 0
            total_rows = 0
            
            for chunk in pd.read_csv(csv_path, chunksize=chunksize):
                chunk_count += 1
                
                # 处理NaN值
                chunk = chunk.fillna(0)
                
                # 添加year列
                chunk['year'] = year
                
                # 转换布尔值
                bool_columns = [col for col in chunk.columns if col.startswith('is') or col.endswith('Estimated') or col.endswith('estimated')]
                for col in bool_columns:
                    if col in chunk.columns:
                        chunk[col] = chunk[col].astype(bool)
                
                # 重新排列列顺序，确保year在最前面
                chunk = chunk[columns_with_year]
                
                # 准备插入SQL
                sql_columns = ', '.join(columns_with_year)
                placeholders = ', '.join(['%s'] * len(columns_with_year))
                sql = f"INSERT INTO {table_name} ({sql_columns}) VALUES ({placeholders})"
                
                # 执行批量插入
                with self.connection.cursor() as cursor:
                    # 转换数据格式
                    data = [tuple(x) for x in chunk.values]
                    cursor.executemany(sql, data)
                
                self.connection.commit()
                
                rows_in_chunk = len(chunk)
                total_rows += rows_in_chunk
                logger.info(f"已导入第 {chunk_count} 批, {rows_in_chunk} 行, 累计: {total_rows} 行")
            
            logger.info(f"文件导入完成: {csv_path}, 共 {total_rows} 行 -> 分区: p{year}")
            return total_rows
            
        except Exception as e:
            logger.error(f"导入文件 {csv_path} 失败: {e}")
            self.connection.rollback()
            return None
    
    def import_flat_files_by_pattern(self, data_type: str, base_path: Path, file_pattern: str,
                                     create_table_func, start_year: int = 2005, end_year: int = 2024,
                                     specific_years: Optional[List[int]] = None):
        """
        导入扁平结构的数据文件（文件直接在根目录，从文件名解析年份）

        Args:
            data_type: 数据类型名称
            base_path: 基础路径（文件直接在 此路径下，不在年份子文件夹）
            file_pattern: 文件名模式（如 '*_all_data.csv'）
            create_table_func: 创建表的函数
            start_year: 起始年份
            end_year: 结束年份
            specific_years: 指定年份列表
        """
        import re

        if specific_years:
            logger.info(f"开始导入{data_type}（扁平结构），指定年份: {specific_years}")
            years_to_process = specific_years
            min_year, max_year = min(specific_years), max(specific_years)
        else:
            logger.info(f"开始导入{data_type}（扁平结构），年份范围: {start_year}-{end_year}")
            years_to_process = list(range(start_year, end_year + 1))
            min_year, max_year = start_year, end_year

        table_name = TABLE_NAMES[data_type]
        create_table_func(table_name, min_year, max_year)

        stats = {}

        csv_files = list(base_path.glob(file_pattern))
        if not csv_files:
            logger.warning(f"未找到 {data_type} 的文件，路径: {base_path}, 模式: {file_pattern}")
            return stats

        year_pattern = re.compile(r'^(\d{4})_')
        file_year_map = {}

        for csv_file in csv_files:
            filename = csv_file.name
            match = year_pattern.match(filename)
            if match:
                file_year = int(match.group(1))
                if start_year <= file_year <= end_year:
                    if specific_years is None or file_year in specific_years:
                        file_year_map[csv_file] = file_year

        for csv_file, year in sorted(file_year_map.items(), key=lambda x: x[1]):
            logger.info(f"处理文件: {csv_file.name} -> 年份: {year}")

            self.add_partition(table_name, year)

            rows_imported = self.import_csv_to_table(csv_file, table_name, year)
            if rows_imported is not None:
                stats[year] = rows_imported

        logger.info("\n" + "=" * 50)
        logger.info(f"{data_type} 导入完成统计:")
        logger.info("=" * 50)
        for year, count in sorted(stats.items()):
            logger.info(f"{year}年: {count:,} 行 -> 分区: p{year}")
        if stats:
            logger.info(f"\n总计: {sum(stats.values()):,} 行")

        return stats

    def import_data_by_type(self, data_type: str, base_path: Path, file_pattern: str,
                         create_table_func, start_year: int = 2005, end_year: int = 2024,
                         specific_years: Optional[List[int]] = None):
        """
        通用数据导入函数（适用于子文件夹结构，如 hs转换结果/2005/*.csv）

        Args:
            data_type: 数据类型名称
            base_path: 基础路径
            file_pattern: 文件名模式
            create_table_func: 创建表的函数
            start_year: 起始年份
            end_year: 结束年份
            specific_years: 指定年份列表（如果提供，则只导入这些年份）
        """
        if specific_years:
            logger.info(f"开始导入{data_type}，指定年份: {specific_years}")
            years_to_process = specific_years
            min_year, max_year = min(specific_years), max(specific_years)
        else:
            logger.info(f"开始导入{data_type}，年份范围: {start_year}-{end_year}")
            years_to_process = list(range(start_year, end_year + 1))
            min_year, max_year = start_year, end_year
        
        # 创建表
        table_name = TABLE_NAMES[data_type]
        create_table_func(table_name, min_year, max_year)
        
        stats = {}
        
        for year in years_to_process:
            year_path = base_path / str(year)
            if not year_path.exists():
                logger.warning(f"年份文件夹不存在: {year_path}")
                continue
            
            # 查找CSV文件
            csv_files = list(year_path.glob(file_pattern))
            
            if not csv_files:
                logger.warning(f"未找到年份 {year} 的 {data_type} 文件")
                continue
            
            # 确保分区存在
            self.add_partition(table_name, year)
            
            # 导入数据
            for csv_file in csv_files:
                rows_imported = self.import_csv_to_table(csv_file, table_name, year)
                if rows_imported is not None:
                    stats[year] = rows_imported
        
        # 显示统计信息
        logger.info("\n" + "=" * 50)
        logger.info(f"{data_type} 导入完成统计:")
        logger.info("=" * 50)
        for year, count in sorted(stats.items()):
            logger.info(f"{year}年: {count:,} 行 -> 分区: p{year}")
        if stats:
            logger.info(f"\n总计: {sum(stats.values()):,} 行")
        
        return stats
    
    def import_raw_trade_data(self, base_path: Path, start_year: int = 2005, end_year: int = 2024,
                            specific_years: Optional[List[int]] = None):
        """导入原始数据（扁平结构，文件直接在根目录）"""
        return self.import_flat_files_by_pattern(
            'raw_trade',
            base_path,
            '*_all_data.csv',
            self.create_raw_trade_table,
            start_year,
            end_year,
            specific_years
        )

    def import_hs_conversion_data(self, base_path: Path, start_year: int = 2005, end_year: int = 2024,
                                 specific_years: Optional[List[int]] = None):
        """导入HS转换结果数据（子文件夹结构，文件在年份子目录中）"""
        return self.import_data_by_type(
            'hs_conversion',
            base_path,
            '*_all_data_hs2022.csv',
            self.create_hs_conversion_table,
            start_year,
            end_year,
            specific_years
        )

    def import_re_import_export_data(self, base_path: Path, start_year: int = 2005, end_year: int = 2024,
                                    specific_years: Optional[List[int]] = None):
        """导入再进口与再出口处理数据（扁平结构）"""
        return self.import_flat_files_by_pattern(
            're_import_export',
            base_path,
            '*_all_data_hs2022_net.csv',
            self.create_re_import_export_table,
            start_year,
            end_year,
            specific_years
        )

    def get_table_stats(self, table_name: str, years: Optional[List[int]] = None):
        """
        获取分区表的统计信息
        
        Args:
            table_name: 表名
            years: 指定年份列表，None则查询所有年份
        """
        if years is None:
            years = range(2005, 2025)
        
        stats = {}
        total = 0
        
        try:
            with self.connection.cursor() as cursor:
                # 获取各分区统计
                for year in years:
                    partition_name = f'p{year}'
                    cursor.execute(f"""
                        SELECT TABLE_ROWS 
                        FROM information_schema.PARTITIONS 
                        WHERE TABLE_SCHEMA = DATABASE() 
                        AND TABLE_NAME = '{table_name}' 
                        AND PARTITION_NAME = '{partition_name}'
                    """)
                    result = cursor.fetchone()
                    if result:
                        count = result['TABLE_ROWS']
                        stats[year] = count
                        total += count
                
                # 获取总行数
                cursor.execute(f"SELECT COUNT(*) as count FROM {table_name}")
                actual_total = cursor.fetchone()['count']
            
            logger.info("\n" + "=" * 50)
            logger.info(f"分区表 {table_name} 统计:")
            logger.info("=" * 50)
            for year, count in sorted(stats.items()):
                logger.info(f"分区 p{year}: {count:,} 行")
            if stats:
                logger.info(f"\n总计: {actual_total:,} 行")
            
            return stats
        except Exception as e:
            logger.error(f"获取表统计信息失败: {e}")
            return None
    
    def show_partition_info(self, table_name: str):
        """显示表的分区信息"""
        try:
            with self.connection.cursor() as cursor:
                cursor.execute(f"""
                    SELECT PARTITION_NAME, PARTITION_METHOD, PARTITION_EXPRESSION, TABLE_ROWS
                    FROM information_schema.PARTITIONS
                    WHERE TABLE_SCHEMA = DATABASE()
                    AND TABLE_NAME = '{table_name}'
                    ORDER BY PARTITION_ORDINAL_POSITION
                """)
                partitions = cursor.fetchall()
            
            logger.info("\n" + "=" * 60)
            logger.info(f"分区表 {table_name} 详细信息:")
            logger.info("=" * 60)
            for p in partitions:
                logger.info(f"  {p['PARTITION_NAME']}: {p['TABLE_ROWS']:,} 行")
            
            return partitions
        except Exception as e:
            logger.error(f"获取分区信息失败: {e}")
            return None


def main():
    """主函数"""
    print("=" * 60)
    print("CSV数据导入MySQL工具（分区表方案）")
    print("=" * 60)
    print("\n📊 三个表:")
    print("  1. raw_trade_data - 原始数据表")
    print("  2. hs_conversion_results - HS转换结果表")
    print("  3. re_import_export_processing - 再进口与再出口处理表")
    print("\n📊 数据规模:")
    print("   每年约300万条数据")
    print("   2005-2024年共20年")
    print("   总计约6000万条数据/表")
    print("   ✅ 采用分区表方案，统一表名，按年份分区")
    
    # 创建导入器实例
    importer = MySQLCSVImporter(DB_CONFIG)
    
    # 步骤1: 创建数据库
    print("\n" + "=" * 60)
    print("步骤1: 创建数据库...")
    print("=" * 60)
    if not importer.create_database(DATABASE_NAME):
        print("创建数据库失败，程序退出")
        return
    
    # 步骤2: 连接到数据库
    print("\n" + "=" * 60)
    print("步骤2: 连接到数据库...")
    print("=" * 60)
    if not importer.connect(DATABASE_NAME):
        print("连接数据库失败，程序退出")
        return
    
    try:
        # 步骤3: 选择要导入的表
        print("\n" + "=" * 60)
        print("步骤3: 选择要导入的表...")
        print("=" * 60)
        print("请选择要导入的表:")
        print("1. 全部三个表")
        print("2. 仅原始数据表 (raw_trade_data)")
        print("3. 仅HS转换结果表 (hs_conversion_results)")
        print("4. 仅再进口与再出口处理表 (re_import_export_processing)")
        print("5. 跳过导入（仅查看现有数据）")
        
        table_choice = input("请输入选项 (1-5): ").strip()
        
        # 步骤4: 选择年份范围
        print("\n" + "=" * 60)
        print("步骤4: 选择年份范围...")
        print("=" * 60)
        print("请选择要导入的年份范围:")
        print("1. 全部年份 (2005-2024)")
        print("2. 指定年份")
        
        year_choice = input("请输入选项 (1-2): ").strip()
        
        start_year, end_year = 2005, 2024
        years = None
        if year_choice == '2':
            year_input = input("请输入要导入的年份（多个年份用逗号分隔): ").strip()
            years = [int(y.strip()) for y in year_input.split(',')]
            years.sort()
            start_year = min(years)
            end_year = max(years)
        
        # 导入数据
        if table_choice == '1':
            # 导入全部三个表
            importer.import_raw_trade_data(PATHS['raw_trade'], start_year, end_year, specific_years=years)
            importer.import_hs_conversion_data(PATHS['hs_conversion'], start_year, end_year, specific_years=years)
            importer.import_re_import_export_data(PATHS['re_import_export'], start_year, end_year, specific_years=years)
        elif table_choice == '2':
            importer.import_raw_trade_data(PATHS['raw_trade'], start_year, end_year, specific_years=years)
        elif table_choice == '3':
            importer.import_hs_conversion_data(PATHS['hs_conversion'], start_year, end_year, specific_years=years)
        elif table_choice == '4':
            importer.import_re_import_export_data(PATHS['re_import_export'], start_year, end_year, specific_years=years)
        
        # 步骤5: 查看数据库统计
        print("\n" + "=" * 60)
        print("步骤5: 查看数据库统计...")
        print("=" * 60)
        
        tables_to_check = []
        if table_choice == '1':
            tables_to_check = ['raw_trade', 'hs_conversion', 're_import_export']
        elif table_choice == '2':
            tables_to_check = ['raw_trade']
        elif table_choice == '3':
            tables_to_check = ['hs_conversion']
        elif table_choice == '4':
            tables_to_check = ['re_import_export']
        
        for data_type in tables_to_check:
            table_name = TABLE_NAMES[data_type]
            print(f"\n--- {table_name} ---")
            importer.show_partition_info(table_name)
            importer.get_table_stats(table_name, years)
        
        print("\n" + "=" * 60)
        print("✅ 操作完成!")
        print("=" * 60)
        print("\n📝 查询示例:")
        print("  -- 查询2005年数据（自动使用p2005分区）:")
        print("  SELECT * FROM raw_trade_data WHERE year = 2005 LIMIT 100;")
        print("\n  -- 查询某个商品在2005年的数据:")
        print("  SELECT * FROM hs_conversion_results WHERE year = 2005 AND cmdCode = '390110';")
        print("\n  -- 删除某个年份的数据（非常快！直接删除分区）:")
        print("  ALTER TABLE re_import_export_processing DROP PARTITION p2005;")
        print("\n  -- 查看分区信息:")
        print("  SELECT PARTITION_NAME, TABLE_ROWS FROM information_schema.PARTITIONS WHERE TABLE_NAME = 'raw_trade_data';")
        print("\n  -- 为2025年添加新分区:")
        print("  ALTER TABLE raw_trade_data DROP PARTITION p_future;")
        print("  ALTER TABLE raw_trade_data ADD PARTITION (PARTITION p2025 VALUES LESS THAN (2026), PARTITION p_future VALUES LESS THAN MAXVALUE);")
        
    finally:
        importer.disconnect()


if __name__ == '__main__':
    main()
