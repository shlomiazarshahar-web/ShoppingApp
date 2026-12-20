בנייה מחדש של אפליקציית הקניות בלי פקודות ממך
==================================================

מה יש כאן:
- setup-ssh.bat  - הגדרה חד-פעמית. לוחצים פעמיים, כותבים שם משתמש של ה-NAS
                   (Enter = Shlomi) ואת הסיסמה של ה-NAS. אחר כך Claude יכול
                   להתחבר ל-NAS עם מפתח, בלי סיסמה.
- deploy.bat     - בונה מחדש ומפעיל מחדש את הקונטיינרים של האפליקציה
                   (docker compose up -d --build --force-recreate) ומציג את המצב.
                   זו סביבת production: Claude מריץ אותו רק באישור שלך. אפשר גם ללחוץ עליו פעמיים.

המפתח: %USERPROFILE%\.ssh\shopping_nas (בלי סיסמה, רק למחשב הזה).
הכינוי ב-SSH: shoppingnas (בקובץ %USERPROFILE%\.ssh\config).

ביטול הגישה: למחוק את השורה shopping-claude מתוך ~/.ssh/authorized_keys ב-NAS.
