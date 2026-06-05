import pandas as pd
import os
import glob
import argparse
from concurrent.futures import ProcessPoolExecutor, as_completed
from pathlib import Path


def analyze_single_csv(file_path, return_stats=False):
    """分析单个 CSV 文件"""
    try:
        df = pd.read_csv(file_path)
    except Exception as e:
        print(f"  读取文件失败: {e}")
        if return_stats:
            return None
        return

    # 过滤掉 flowCode=RM 和 RX 的数据
    filtered_count = 0
    if 'flowCode' in df.columns:
        original_count = len(df)
        df = df[~df['flowCode'].isin(['RM', 'RX'])]
        filtered_count = original_count - len(df)
        if filtered_count > 0:
            print(f"  已过滤 flowCode=RM 或 RX 的数据: {filtered_count} 行")

    total_rows = len(df)
    print(f"  总行数: {total_rows}")
    print("  " + "=" * 60)

    # 初始化统计数据
    stats = {
        'filename': os.path.basename(file_path),
        'total_rows': total_rows,
        'filtered_rm_rx': filtered_count
    }

    # 1. 检查 qty、netWgt、primaryValue 的 0 值和空值情况
    print("\n  === 0值和空值情况统计 ===")
    columns_to_check = ['qty', 'netWgt', 'primaryValue']
    for col in columns_to_check:
        if col in df.columns:
            zero_count = (df[col] == 0).sum()
            null_count = df[col].isna().sum()
            zero_ratio = zero_count / total_rows * 100 if total_rows > 0 else 0
            null_ratio = null_count / total_rows * 100 if total_rows > 0 else 0
            print(f"  {col}: 0值={zero_count}({zero_ratio:.2f}%), 空值={null_count}({null_ratio:.2f}%)")
            stats[f'{col}_zero'] = zero_count
            stats[f'{col}_null'] = null_count
        else:
            print(f"  {col}: 列不存在")
            stats[f'{col}_zero'] = None
            stats[f'{col}_null'] = None

    # 2. 检查 qtyUnitCode 的取值情况
    print("\n  === qtyUnitCode取值情况 ===")
    if 'qtyUnitCode' in df.columns:
        print(f"  唯一值数量: {df['qtyUnitCode'].nunique()}")
        print("  各取值及其数量:")
        print(df['qtyUnitCode'].value_counts().to_string().replace('\n', '\n  '))
    else:
        print("  qtyUnitCode列不存在")

    # 3. 检查 reporterCode = partnerCode 的记录情况
    print("\n  === reporterCode = partnerCode的记录情况 ===")
    equal_count = 0
    if 'reporterCode' in df.columns and 'partnerCode' in df.columns:
        equal_count = (df['reporterCode'] == df['partnerCode']).sum()
        equal_ratio = equal_count / total_rows * 100 if total_rows > 0 else 0
        print(f"  reporterCode = partnerCode 的记录数量: {equal_count}")
        print(f"  占比: {equal_ratio:.2f}%")
    else:
        if 'reporterCode' not in df.columns:
            print("  reporterCode列不存在")
        if 'partnerCode' not in df.columns:
            print("  partnerCode列不存在")
    stats['reporter_eq_partner'] = equal_count

    print("\n  " + "=" * 60)

    if return_stats:
        return stats


"""分析中用到的字段"""
ANALYSIS_COLS = [
    'flowCode', 'qty', 'netWgt', 'primaryValue',
    'qtyUnitCode', 'reporterCode', 'partnerCode',
]

"""dtype 映射：提前指定类型，加速 CSV 解析"""
ANALYSIS_DTYPES = {
    'flowCode': str,
    'qty': float,
    'netWgt': float,
    'primaryValue': float,
    'qtyUnitCode': str,
    'reporterCode': str,
    'partnerCode': str,
}


def _analyze_single_file_worker(file_path: str) -> dict:
    """
    工作进程：分析单个 CSV 文件，返回包含统计数据和格式化输出的结果。
    避免并行打印混乱，将输出文本打包在结果中。
    """
    lines = []
    def emit(msg=""):
        lines.append(msg)

    try:
        df = pd.read_csv(
            file_path,
            usecols=ANALYSIS_COLS,
            dtype=ANALYSIS_DTYPES,
            low_memory=False,
        )
    except Exception as e:
        return {
            "status": "failed",
            "file": os.path.basename(file_path),
            "error": str(e),
            "output": f"  读取文件失败: {e}",
        }

    filename = os.path.basename(file_path)
    stats = {
        'filename': filename,
        'total_rows': 0,
        'filtered_rm_rx': 0,
    }

    # 过滤 flowCode=RM/RX
    filtered_count = 0
    if 'flowCode' in df.columns:
        original_count = len(df)
        df = df[~df['flowCode'].isin(['RM', 'RX'])]
        filtered_count = original_count - len(df)
    total_rows = len(df)
    stats['total_rows'] = total_rows
    stats['filtered_rm_rx'] = filtered_count

    emit(f"  flowCode 过滤 RM/RX: {filtered_count} 行")
    emit(f"  总行数: {total_rows}")
    emit("  " + "=" * 60)

    # 1. qty / netWgt / primaryValue 的 0 值和空值
    emit("\n  === 0值和空值情况统计 ===")
    for col in ['qty', 'netWgt', 'primaryValue']:
        if col in df.columns:
            zero_count = (df[col] == 0).sum()
            null_count = df[col].isna().sum()
            zero_ratio = zero_count / total_rows * 100 if total_rows > 0 else 0
            null_ratio = null_count / total_rows * 100 if total_rows > 0 else 0
            emit(f"  {col}: 0值={zero_count}({zero_ratio:.2f}%), 空值={null_count}({null_ratio:.2f}%)")
            stats[f'{col}_zero'] = int(zero_count)
            stats[f'{col}_null'] = int(null_count)
        else:
            emit(f"  {col}: 列不存在")
            stats[f'{col}_zero'] = None
            stats[f'{col}_null'] = None

    # 2. qtyUnitCode
    emit("\n  === qtyUnitCode取值情况 ===")
    if 'qtyUnitCode' in df.columns:
        emit(f"  唯一值数量: {df['qtyUnitCode'].nunique()}")
        emit("  各取值及其数量:")
        for val, cnt in df['qtyUnitCode'].value_counts().items():
            emit(f"    {val}: {cnt}")
    else:
        emit("  qtyUnitCode列不存在")

    # 3. reporterCode == partnerCode
    emit("\n  === reporterCode = partnerCode的记录情况 ===")
    equal_count = 0
    if 'reporterCode' in df.columns and 'partnerCode' in df.columns:
        equal_count = int((df['reporterCode'] == df['partnerCode']).sum())
        equal_ratio = equal_count / total_rows * 100 if total_rows > 0 else 0
        emit(f"  reporterCode = partnerCode 的记录数量: {equal_count}")
        emit(f"  占比: {equal_ratio:.2f}%")
    else:
        if 'reporterCode' not in df.columns:
            emit("  reporterCode列不存在")
        if 'partnerCode' not in df.columns:
            emit("  partnerCode列不存在")
    stats['reporter_eq_partner'] = equal_count

    emit("\n  " + "=" * 60)

    return {
        "status": "success",
        "file": filename,
        "stats": stats,
        "output": "\n".join(lines),
    }


def generate_summary(stats_list):
    """生成汇总信息"""
    if not stats_list:
        print("没有可用的统计数据")
        return

    total_files = len(stats_list)
    total_rows = sum(s['total_rows'] for s in stats_list)
    total_filtered = sum(s['filtered_rm_rx'] for s in stats_list)

    total_zero = {
        'qty': sum(s['qty_zero'] for s in stats_list if s['qty_zero'] is not None),
        'netWgt': sum(s['netWgt_zero'] for s in stats_list if s['netWgt_zero'] is not None),
        'primaryValue': sum(s['primaryValue_zero'] for s in stats_list if s['primaryValue_zero'] is not None)
    }

    total_null = {
        'qty': sum(s['qty_null'] for s in stats_list if s['qty_null'] is not None),
        'netWgt': sum(s['netWgt_null'] for s in stats_list if s['netWgt_null'] is not None),
        'primaryValue': sum(s['primaryValue_null'] for s in stats_list if s['primaryValue_null'] is not None)
    }

    total_reporter_eq_partner = sum(s['reporter_eq_partner'] for s in stats_list)

    print("\n" + "=" * 80)
    print("最终汇总")
    print("=" * 80)
    print(f"文件总数: {total_files}")
    print(f"总记录数: {total_rows}")
    print(f"过滤的 RM/RX 记录数: {total_filtered}")
    print("\n0 值总计:")
    for col, count in total_zero.items():
        print(f"  {col}: {count}")
    print("\n空值总计:")
    for col, count in total_null.items():
        print(f"  {col}: {count}")
    print(f"\nreporterCode = partnerCode 总计: {total_reporter_eq_partner}")
    print("=" * 80)

    return stats_list


def save_stats_to_csv(stats_list, output_path="analysis_summary.csv"):
    """保存统计数据到 CSV 文件"""
    if not stats_list:
        return

    df = pd.DataFrame(stats_list)

    columns = ['filename', 'total_rows', 'filtered_rm_rx',
               'qty_zero', 'qty_null',
               'netWgt_zero', 'netWgt_null',
               'primaryValue_zero', 'primaryValue_null',
               'reporter_eq_partner']
    df = df[columns]

    df.to_csv(output_path, index=False, encoding='utf-8-sig')
    print(f"\n统计结果已保存到: {os.path.abspath(output_path)}")


def analyze_folder(folder_path):
    """分析文件夹下所有 CSV 文件（多进程并行）"""
    folder = Path(folder_path)
    print(f"分析文件夹: {folder}")
    print("=" * 80)

    csv_files = sorted(
        str(p) for p in folder.glob("*.csv")
        if p.is_file() and not p.name.startswith(".")
    )

    if not csv_files:
        print("未找到 CSV 文件")
        return []

    num_workers = min(os.cpu_count() or 4, len(csv_files), 8)

    print(f"找到 {len(csv_files)} 个 CSV 文件")
    print(f"并行进程数: {num_workers}")
    print(f"每文件仅读取 {len(ANALYSIS_COLS)} 列（原 60 列）")
    print()

    stats_list = []
    completed_count = 0

    with ProcessPoolExecutor(max_workers=num_workers) as executor:
        future_map = {executor.submit(_analyze_single_file_worker, p): p for p in csv_files}

        for future in as_completed(future_map):
            completed_count += 1
            result = future.result()
            filepath = future_map[future]
            filename = os.path.basename(filepath)

            if result["status"] == "success":
                stats_list.append(result["stats"])
                print(f"[{completed_count:,}/{len(csv_files):,}] {filename}")
                print(result["output"])
                print()
            else:
                print(f"[{completed_count:,}/{len(csv_files):,}] {filename} | 失败: {result['error']}")
                print()

    print("=" * 80)

    return stats_list


def main():
    parser = argparse.ArgumentParser(
        description='分析 CSV 文件的 0 值、qtyUnitCode 取值、reporterCode=partnerCode 等情况'
    )
    parser.add_argument(
        'path',
        nargs='?',
        help='CSV 文件路径或包含 CSV 文件的文件夹路径（默认使用交互式输入）'
    )
    parser.add_argument(
        '-o', '--output',
        help='保存统计结果的 CSV 文件路径（默认: analysis_summary.csv）'
    )

    args = parser.parse_args()

    stats_list = []

    if args.path:
        target_path = os.path.abspath(args.path)

        if os.path.isfile(target_path) and target_path.endswith('.csv'):
            print(f"分析文件: {target_path}")
            print("=" * 80)
            stats = analyze_single_csv(target_path, return_stats=True)
            if stats:
                stats_list = [stats]
        elif os.path.isdir(target_path):
            stats_list = analyze_folder(target_path)
        else:
            print(f"错误: '{target_path}' 不是有效的 CSV 文件或文件夹")
    else:
        print("=" * 80)
        print("CSV 文件分析工具")
        print("=" * 80)
        print("\n请选择分析方式:")
        print("  1. 分析单个 CSV 文件")
        print("  2. 分析文件夹下所有 CSV 文件")
        print("  3. 使用脚本所在文件夹（默认）")
        print("  q. 退出")

        choice = input("\n请输入选项 (1/2/3/q): ").strip()

        if choice == 'q':
            print("退出")
            return
        elif choice == '1':
            file_path = input("请输入 CSV 文件路径: ").strip()
            file_path = os.path.abspath(file_path)
            if os.path.isfile(file_path) and file_path.endswith('.csv'):
                print(f"\n分析文件: {file_path}")
                print("=" * 80)
                stats = analyze_single_csv(file_path, return_stats=True)
                if stats:
                    stats_list = [stats]
            else:
                print(f"错误: '{file_path}' 不是有效的 CSV 文件")
        elif choice == '2':
            folder_path = input("请输入文件夹路径: ").strip()
            folder_path = os.path.abspath(folder_path)
            if os.path.isdir(folder_path):
                stats_list = analyze_folder(folder_path)
            else:
                print(f"错误: '{folder_path}' 不是有效的文件夹")
        elif choice == '3':
            folder_path = os.path.dirname(os.path.abspath(__file__))
            stats_list = analyze_folder(folder_path)
        else:
            print("无效选项，退出")

    if stats_list:
        generate_summary(stats_list)

        save_choice = input("\n是否保存统计结果到 CSV 文件? (y/n): ").strip().lower()
        if save_choice == 'y':
            output_path = args.output if args.output else "analysis_summary.csv"
            save_stats_to_csv(stats_list, output_path)
    else:
        print("没有成功分析任何文件")


if __name__ == "__main__":
    main()
