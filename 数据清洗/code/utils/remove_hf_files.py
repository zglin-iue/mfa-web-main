from huggingface_hub import HfApi
import os
import time

API_KEY = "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"
REPO_ID = "lzgcas/UNComtradeDataset"
BASE_PATH = "铝产品与塑料05-24"
TARGET_FOLDER = "raw_data"

api = HfApi()

def remove_year_folders():
    print("=" * 60)
    print("开始重组 HuggingFace 仓库文件夹结构")
    print("=" * 60)
    print(f"仓库: {REPO_ID}")
    print(f"源路径: {BASE_PATH}/<年份>/")
    print(f"目标路径: {BASE_PATH}/{TARGET_FOLDER}/")
    print("=" * 60)

    list_path = f"{BASE_PATH}"
    all_files = api.list_repo_files(
        repo_id=REPO_ID,
        repo_type="dataset",
        token=API_KEY
    )

    year_folders = {}
    for file in all_files:
        if file.startswith(f"{BASE_PATH}/") and "/" in file[len(BASE_PATH) + 1:]:
            parts = file.split("/")
            if len(parts) >= 3 and parts[2].isdigit() and 2000 <= int(parts[2]) <= 2100:
                year = parts[2]
                if year not in year_folders:
                    year_folders[year] = []
                year_folders[year].append(file)

    if not year_folders:
        print("未找到年份文件夹下的文件，结构可能已经是最新的。")
        return

    print(f"\n找到 {len(year_folders)} 个年份文件夹:")
    for year in sorted(year_folders.keys()):
        print(f"  {year}: {len(year_folders[year])} 个文件")
    print()

    total_files = sum(len(files) for files in year_folders.values())
    print(f"总共需要处理 {total_files} 个文件")
    print("-" * 60)

    processed = 0
    success_count = 0
    error_count = 0

    for year in sorted(year_folders.keys()):
        print(f"\n处理 {year} 年文件夹 ({len(year_folders[year])} 个文件)...")
        print("-" * 40)

        for old_path in year_folders[year]:
            parts = old_path.split("/")
            file_name = parts[-1]
            new_path = f"{BASE_PATH}/{TARGET_FOLDER}/{file_name}"

            print(f"  移动: {parts[2]}/{file_name} -> {TARGET_FOLDER}/{file_name}")

            try:
                api.upload_file(
                    path_or_fileobj=old_path,
                    path_in_repo=new_path,
                    repo_id=REPO_ID,
                    repo_type="dataset",
                    token=API_KEY
                )
                print(f"    ✓ 上传成功")

                api.delete_file(
                    path_in_repo=old_path,
                    repo_id=REPO_ID,
                    repo_type="dataset",
                    token=API_KEY
                )
                print(f"    ✓ 删除旧文件成功")

                success_count += 1
            except Exception as e:
                print(f"    ✗ 失败: {e}")
                error_count += 1

            processed += 1
            if processed % 10 == 0:
                print(f"\n  进度: {processed}/{total_files} ({processed*100//total_files}%)")
                time.sleep(1)

        try:
            empty_check_path = f"{BASE_PATH}/{year}"
            api.delete_file(
                path_in_repo=f"{empty_check_path}/.gitkeep" if False else empty_check_path,
                repo_id=REPO_ID,
                repo_type="dataset",
                token=API_KEY
            )
            print(f"  清理年份文件夹: {year}")
        except:
            pass

    print("\n" + "=" * 60)
    print("处理完成！")
    print(f"成功: {success_count} 个文件")
    print(f"失败: {error_count} 个文件")
    print(f"仓库地址: https://huggingface.co/datasets/{REPO_ID}")
    print(f"查看路径: {BASE_PATH}/{TARGET_FOLDER}/")
    print("=" * 60)

if __name__ == "__main__":
    remove_year_folders()