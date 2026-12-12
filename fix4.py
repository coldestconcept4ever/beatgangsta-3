path = "src/App.tsx"
with open(path, "r") as f:
    lines = f.readlines()

for i, l in enumerate(lines):
    if 'handlePushReaperSync' in l:
        lines[i+3] = "                                 className={`flex items-center justify-center gap-2 rounded-full px-6 py-2.5 font-black text-[10px] uppercase tracking-widest transition-all ${\n"
        lines[i+4] = "                                   isPushingReaperSync\n"
        lines[i+5] = "                                     ? 'bg-slate-400 text-white cursor-not-allowed'\n"
        lines[i+6] = "                                     : theme === 'coldest' ? 'bg-sky-600 text-white hover:bg-sky-500 shadow-lg shadow-sky-500/20 active:scale-95' :\n"
        lines[i+7] = "                                       theme === 'chef-mode' ? 'bg-orange-600 text-white hover:bg-orange-500 shadow-lg shadow-orange-500/20 active:scale-95' :\n"
        lines[i+8] = "                                       theme === 'crazy-bird' ? 'bg-red-600 text-white hover:bg-red-500 shadow-lg shadow-red-500/20 active:scale-95' :\n"
        lines[i+9] = "                                       'bg-emerald-600 text-white hover:bg-emerald-500 shadow-lg shadow-emerald-500/20 active:scale-95'\n"
        lines[i+10] = "                                 }`}\n"
        del lines[i+11 : i+15]
        break

with open(path, "w") as f:
    f.writelines(lines)
print("fix4 completed successfully")
