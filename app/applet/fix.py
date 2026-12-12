with open("src/App.tsx", "r") as f:
    code = f.read()

# Fix nested / duplicate theme coldest ternaries
code = code.replace(
    "'theme === \\'coldest\\' ? \\'bg-sky-500 text-white\\' : theme === \\'chef-mode\\' ? \\'bg-orange-500 text-white\\' : theme === \\'crazy-bird\\' ? \\'bg-red-500 text-white\\' : \\'bg-emerald-500 text-white\\'",
    "theme === 'coldest' ? 'bg-sky-500 text-white' : theme === 'chef-mode' ? 'bg-orange-500 text-white' : theme === 'crazy-bird' ? 'bg-red-500 text-white' : 'bg-emerald-500 text-white'"
)

# Also fix general double replacements if any
code = code.replace("theme === 'coldest' ? 'bg-sky-500 text-white shadow-sm' : theme === 'coldest' ? 'bg-sky-500 text-white'", "theme === 'coldest' ? 'bg-sky-500 text-white shadow-sm'")

with open("src/App.tsx", "w") as f:
    f.write(code)

print("Fix script executed successfully")
