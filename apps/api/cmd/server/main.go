package main

import (
	"context"
	"log"
	"net/http"
	"os"
	"os/signal"
	"syscall"
	"time"

	"github.com/addrpass/addrpass/apps/api/internal/observability"

	"github.com/addrpass/addrpass/apps/api/internal/config"
	"github.com/addrpass/addrpass/apps/api/internal/database"
	"github.com/addrpass/addrpass/apps/api/internal/router"
)

func main() {
	cfg, err := config.Load()
	if err != nil {
		log.Fatalf("Refusing to start: %v", err)
	}
	if cfg.IsDevelopment() {
		log.Println("WARNING: APP_ENV=development — relaxed security defaults are active")
	}

	// Error reporting. Without SENTRY_DSN failures are only logged.
	environment := cfg.AppEnv
	if environment == "" {
		environment = "production"
	}
	if observability.Init(cfg.SentryDSN, environment) {
		defer observability.Flush(2 * time.Second)
		log.Println("Error reporting is on")
	}

	ctx, cancel := context.WithTimeout(context.Background(), 10*time.Second)
	defer cancel()

	// Database
	pool, err := database.Connect(ctx, cfg.DatabaseURL)
	if err != nil {
		log.Fatalf("Failed to connect to database: %v", err)
	}
	defer pool.Close()

	// Run migrations
	if err := database.RunMigrations(ctx, pool, findMigrationsDir()); err != nil {
		log.Fatalf("Failed to run migrations: %v", err)
	}

	app := router.New(cfg, pool, router.Options{})

	// Remove accounts that never verified their email, hourly.
	go func() {
		for {
			purgeCtx, cancel := context.WithTimeout(context.Background(), time.Minute)
			if n, err := app.Auth.PurgeUnverified(purgeCtx); err != nil {
				observability.Error(purgeCtx, "purge unverified accounts", err)
			} else if n > 0 {
				log.Printf("Removed %d unverified accounts", n)
			}
			cancel()
			time.Sleep(time.Hour)
		}
	}()

	// Server
	srv := &http.Server{
		Addr:         ":" + cfg.Port,
		Handler:      app.Handler,
		ReadTimeout:  10 * time.Second,
		WriteTimeout: 10 * time.Second,
		IdleTimeout:  60 * time.Second,
	}

	// Graceful shutdown
	done := make(chan struct{})
	go func() {
		defer close(done)
		sigCh := make(chan os.Signal, 1)
		signal.Notify(sigCh, syscall.SIGINT, syscall.SIGTERM)
		<-sigCh

		shutdownCtx, shutdownCancel := context.WithTimeout(context.Background(), 10*time.Second)
		defer shutdownCancel()

		log.Println("Shutting down server...")
		if err := srv.Shutdown(shutdownCtx); err != nil {
			log.Printf("Shutdown: %v", err)
		}
	}()

	log.Printf("AddrPass API v2 running on :%s", cfg.Port)
	if err := srv.ListenAndServe(); err != nil && err != http.ErrServerClosed {
		log.Fatalf("Server failed: %v", err)
	}
	<-done
	// Let in-flight webhook deliveries finish before the pool closes.
	app.Webhooks.Wait()
}

func findMigrationsDir() string {
	dirs := []string{
		"migrations",
		"apps/api/migrations",
		"/app/migrations",
	}
	for _, d := range dirs {
		if _, err := os.Stat(d); err == nil {
			return d
		}
	}
	return "migrations"
}
