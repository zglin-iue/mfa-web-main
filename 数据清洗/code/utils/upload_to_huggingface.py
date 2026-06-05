from huggingface_hub import HfApi
import os
import time
from tqdm import tqdm

API_KEY = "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"
REPO_ID = "lzgcas/UNComtradeDataset"

UPLOAD_TIMEOUT = 300
MAX_RETRIES = 3
RETRY_DELAY = 10

api = HfApi()

def get_remote_folder_structure():
    try:
        all_files = api.list_repo_files(
            repo_id=REPO_ID,
            repo_type="dataset",
            token=API_KEY
        )

        folders = {}
        for file in all_files:
            parts = file.split("/")
            if len(parts) >= 2:
                folder = parts[0]
                if folder not in folders:
                    folders[folder] = {"files": [], "subfolders": set()}
                if len(parts) >= 3:
                    folders[folder]["subfolders"].add(parts[1])
                else:
                    folders[folder]["files"].append(parts[1])
        return folders
    except Exception as e:
        return None

def print_banner():
    print("\n" + "=" * 60)
    print("       HuggingFace 数据上传工具")
    print("=" * 60)

def show_remote_repo_structure():
    print("\n【步骤0】查看HuggingFace仓库当前结构")
    print("-" * 40)
    print(f"仓库: {REPO_ID}")
    print("-" * 40)

    try:
        all_files = api.list_repo_files(
            repo_id=REPO_ID,
            repo_type="dataset",
            token=API_KEY
        )

        folders = {}
        for file in all_files:
            parts = file.split("/")
            if len(parts) >= 2:
                folder = parts[0]
                if folder not in folders:
                    folders[folder] = {"files": [], "subfolders": set()}
                if len(parts) >= 3:
                    folders[folder]["subfolders"].add(parts[1])
                else:
                    folders[folder]["files"].append(parts[1])

        if not folders:
            print("  (仓库为空)")
        else:
            for folder in sorted(folders.keys()):
                subfolders = folders[folder]["subfolders"]
                files_count = len(folders[folder]["files"])
                sub_count = len(subfolders)

                if subfolders:
                    print(f"  📁 {folder}/")
                    for sf in sorted(subfolders):
                        print(f"      📁 {sf}/")
                else:
                    print(f"  📄 {folder}/ ({files_count} 个文件)")

        print("\n" + "-" * 40)
        print("按回车键继续...")
        input()

    except Exception as e:
        print(f"\n✗ 获取仓库信息失败: {e}")
        print("继续操作...")
        time.sleep(2)

def select_local_path():
    print("\n【步骤1】选择本地路径")
    print("-" * 40)

    default_path = "/Users/linzg/Desktop/CAS Trade Data Analysis Project 2026/data/downloaded_data"
    print(f"默认路径: {default_path}")
    print("  1) 使用默认路径")
    print("  2) 输入自定义路径")

    choice = input("\n请选择 (1/2): ").strip()

    if choice == "2":
        local_path = input("请输入本地文件或文件夹完整路径: ").strip().strip("'\"")
        local_path = os.path.expanduser(local_path)
    else:
        local_path = default_path

    if not os.path.exists(local_path):
        print(f"\n✗ 错误：路径不存在 - {local_path}")
        return None

    if os.path.isfile(local_path):
        file_size_mb = os.path.getsize(local_path) / 1024 / 1024
        print(f"\n✓ 已选择文件: {local_path} ({file_size_mb:.1f}MB)")
    else:
        print(f"\n✓ 已选择文件夹: {local_path}")
        folders = [f for f in os.listdir(local_path) if os.path.isdir(os.path.join(local_path, f))]
        if folders:
            print("  文件夹内容:")
            for f in folders:
                print(f"    - {f}")

    return local_path

def select_target_path():
    print("\n【步骤2】选择HuggingFace仓库目标路径")
    print("-" * 40)

    existing_structure = get_remote_folder_structure()
    available_choices = []
    if existing_structure:
        print("仓库当前文件夹结构:")
        idx = 1
        for folder, info in existing_structure.items():
            if info["subfolders"]:
                for sf in sorted(info["subfolders"]):
                    print(f"  {idx}) 📁 {folder}/{sf}/")
                    available_choices.append(f"{folder}/{sf}")
                    idx += 1
            else:
                print(f"  {idx}) 📄 {folder}/ ({len(info['files'])} 个文件)")
                available_choices.append(folder)
                idx += 1
        print(f"  {idx}) ✏️  输入自定义路径")
        available_choices.append("custom")
        print("-" * 40)

    choice = input("\n请选择目标路径编号: ").strip()

    if choice.isdigit() and 1 <= int(choice) <= len(available_choices):
        idx = int(choice) - 1
        if available_choices[idx] == "custom":
            target = input("请输入自定义路径: ").strip()
        else:
            target = available_choices[idx]
    else:
        print("无效选择，使用默认路径。")
        target = available_choices[0] if available_choices else "上游和中游_csv"

    print(f"\n✓ 已选择目标路径: {REPO_ID}/{target}/")
    return target

def get_remote_files(target_path):
    """获取远程目标路径下已有的文件列表（相对路径集合）"""
    try:
        all_files = api.list_repo_files(
            repo_id=REPO_ID,
            repo_type="dataset",
            token=API_KEY
        )
        prefix = target_path + "/"
        return {f[len(prefix):] for f in all_files if f.startswith(prefix)}
    except Exception:
        return set()

def confirm_upload(local_path, target_path):
    print("\n【步骤3】确认上传信息")
    print("-" * 40)
    path_type = "文件" if os.path.isfile(local_path) else "文件夹"
    print(f"  本地{path_type}: {local_path}")
    print(f"  HuggingFace仓库: {REPO_ID}")
    print(f"  目标路径: {target_path}/")

    files_to_upload = get_upload_files(local_path)
    remote_files = get_remote_files(target_path)

    new_files = []
    dup_files = []
    for local_file, relative_path in files_to_upload:
        if relative_path in remote_files:
            dup_files.append((local_file, relative_path))
        else:
            new_files.append((local_file, relative_path))

    print(f"  新文件: {len(new_files)} 个")
    print(f"  远程已有（同名）: {len(dup_files)} 个")

    if new_files:
        print("\n  新文件列表:")
        for i, (_, relative_path) in enumerate(new_files, 1):
            print(f"    {i:2d}. {relative_path}")

    if dup_files:
        print("\n  远程已有文件:")
        for i, (_, relative_path) in enumerate(dup_files, 1):
            print(f"    {i:2d}. {relative_path}")
        print("\n  ✓ 同名文件将跳过（HuggingFace 上传是原子写入，不完整文件不会残留）")

    if not files_to_upload:
        print(f"\n  ❌ 本地{path_type}中没有找到需要上传的文件。")
        return False, files_to_upload, set()

    print("\n  确认开始上传? (y/n): ", end="")
    if input().strip().lower() != "y":
        return False, files_to_upload, set()

    return True, files_to_upload, remote_files


def _upload_with_watchdog(
    local_path: str,
    remote_path: str,
) -> tuple[bool, str | None]:
    start_time = time.time()
    file_name = remote_path.rsplit("/", 1)[-1]
    file_size_mb = os.path.getsize(local_path) / 1024 / 1024

    try:
        api.upload_file(
            path_or_fileobj=local_path,
            path_in_repo=remote_path,
            repo_id=REPO_ID,
            repo_type="dataset",
            token=API_KEY,
        )
        elapsed = time.time() - start_time
        tqdm.write(f"  ✓ {file_name} ({file_size_mb:.1f}MB, {elapsed:.0f}s)")
        return True, None
    except Exception as e:
        elapsed = time.time() - start_time
        error_str = str(e)
        if elapsed >= UPLOAD_TIMEOUT - 5:
            diag = f"超时（{elapsed:.0f}s ≥ {UPLOAD_TIMEOUT}s 阈值）"
            if "Connection" in error_str or "connect" in error_str.lower():
                diag += "，网络连接失败"
            elif "reset" in error_str.lower():
                diag += "，连接被重置"
            else:
                diag += "，服务器未响应"
            tqdm.write(f"  ✗ {file_name} {diag}")
        else:
            tqdm.write(f"  ✗ {file_name} 错误: {error_str}")
        return False, error_str


def get_upload_files(local_path):
    files_to_upload = []
    if os.path.isfile(local_path):
        file_name = os.path.basename(local_path)
        if not file_name.startswith("._") and file_name != ".DS_Store":
            files_to_upload.append((local_path, file_name))
    else:
        for root, dirs, files in os.walk(local_path):
            for file in files:
                if file.startswith("._") or file == ".DS_Store":
                    continue
                local_file = os.path.join(root, file)
                relative_path = os.path.relpath(local_file, local_path)
                files_to_upload.append((local_file, relative_path))
    return files_to_upload

def upload_to_huggingface():
    print_banner()

    show_remote_repo_structure()

    local_path = select_local_path()
    if not local_path:
        return

    target_path = select_target_path()

    confirmed, files_to_upload, remote_files = confirm_upload(local_path, target_path)
    if not confirmed:
        if not files_to_upload:
            print("\n已退出上传。")
        else:
            print("\n已取消上传。")
        return

    print("\n" + "=" * 60)
    print("开始上传...")
    print("=" * 60)

    total = len(files_to_upload)
    success = 0
    skipped = 0
    failed = 0
    failed_files = []

    pbar = tqdm(files_to_upload, desc="上传中", unit="个", ncols=80)
    for local_file, relative_path in pbar:
        if relative_path in remote_files:
            pbar.set_description(f"跳过: {relative_path}")
            skipped += 1
            continue

        remote_path = f"{target_path}/{relative_path}"
        file_size_mb = os.path.getsize(local_file) / 1024 / 1024
        pbar.set_description(f"上传: {relative_path} ({file_size_mb:.1f}MB)")

        uploaded = False
        for attempt in range(1, MAX_RETRIES + 1):
            if attempt > 1:
                tqdm.write(f"  重试第{attempt}次 ({RETRY_DELAY}s 后)...")
                time.sleep(RETRY_DELAY)

            ok, error = _upload_with_watchdog(local_file, remote_path)
            if ok:
                success += 1
                uploaded = True
                break
        if not uploaded:
            failed += 1
            failed_files.append(relative_path)

    pbar.close()

    print("\n" + "=" * 60)
    print("上传完成！")
    print(f"  成功: {success} 个文件")
    if skipped:
        print(f"  跳过: {skipped} 个文件（远程已存在）")
    print(f"  失败: {failed} 个文件")
    if failed_files:
        print("\n  失败文件列表:")
        for f in failed_files:
            print(f"    - {f}")
        print("\n  可能原因诊断:")
        print("    1) 网络连接不稳定或被中断 — 检查 VPN/代理或切换网络后重试")
        print("    2) HuggingFace 服务器限流或超时 — 间隔一段时间后重试")
        print("    3) 进程被系统挂起（如 macOS 内存压力）— 避免同时运行大量任务")
    print(f"查看仓库: https://huggingface.co/datasets/{REPO_ID}")
    print("=" * 60)

if __name__ == "__main__":
    upload_to_huggingface()