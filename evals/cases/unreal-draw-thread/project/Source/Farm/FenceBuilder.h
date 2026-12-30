#pragma once

#include "CoreMinimal.h"
#include "GameFramework/Actor.h"
#include "FenceBuilder.generated.h"

UCLASS()
class AFenceBuilder : public AActor
{
    GENERATED_BODY()

public:
    AFenceBuilder();
    virtual void OnConstruction(const FTransform& Transform) override;

    UPROPERTY(EditAnywhere, Category = "Fence")
    TObjectPtr<UStaticMesh> PostMesh;

    UPROPERTY(EditAnywhere, Category = "Fence")
    int32 FieldsX = 12;

    UPROPERTY(EditAnywhere, Category = "Fence")
    int32 FieldsY = 10;

    UPROPERTY(EditAnywhere, Category = "Fence")
    float FieldSize = 4000.f;

    UPROPERTY(EditAnywhere, Category = "Fence")
    float Spacing = 100.f;

private:
    void AddPost(const FVector& Location, float Yaw);
};
