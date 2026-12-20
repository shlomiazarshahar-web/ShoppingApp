@echo off
rem Rebuilds and restarts the shopping app containers on the NAS (uses the shoppingnas SSH alias, user Shlomi in the docker group).
rem DOCKER_CONFIG points to /tmp because Shlomi's home (/DATA) and /DATA/.docker aren't readable/writable for that user.
ssh -o BatchMode=yes shoppingnas "export DOCKER_CONFIG=/tmp/shopping-docker; mkdir -p $DOCKER_CONFIG; cd /DATA/AppData/ShoppingApp && docker compose up -d --build --force-recreate && docker compose ps"
set RC=%ERRORLEVEL%
echo.
echo Exit code: %RC%
exit /b %RC%
